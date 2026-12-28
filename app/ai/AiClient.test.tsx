import { expect, test } from "nsh/test";

import { DEFAULT_AI_CONFIG, type AiConfig } from "../settings/config";
import {
  AI_MAX_TEXT_CHARS,
  AiError,
  aiApiKey,
  aiEndpointUrl,
  aiProviderName,
  buildAiRequest,
  chatComplete,
  isLocalAiConfig,
  parseAiResponse,
  resolveAi,
  type AiMessage,
  type AiResolved,
} from "./client";

function cfg(over: Partial<AiConfig>): AiConfig {
  return { ...DEFAULT_AI_CONFIG, ...over };
}

function errorCode(fn: () => unknown): string {
  try {
    fn();
  } catch (cause) {
    if (cause instanceof AiError) return cause.code;
    throw cause;
  }
  throw new Error("expected an AiError");
}

test("resolveAi validates provider, model, endpoint and key without exposing secrets", () => {
  expect(errorCode(() => resolveAi(cfg({}), {}))).toBe("unconfigured");
  expect(errorCode(() => resolveAi(cfg({ provider: "ollama" }), {}))).toBe(
    "missing-model",
  );
  const ollama = resolveAi(
    cfg({ provider: "ollama", model: "llama3.2" }),
    {},
  );
  expect(ollama.endpoint).toBe("http://localhost:11434");
  expect(ollama.model).toBe("llama3.2");
  expect(ollama.apiKeyEnv).toBe(null);

  expect(
    errorCode(() => resolveAi(cfg({ provider: "openai", model: "gpt-4o-mini" }), {})),
  ).toBe("missing-key");
  const secret = "sk-test-secret-value";
  const openai = resolveAi(
    cfg({
      provider: "openai",
      model: "gpt-4o-mini",
      apiKeyEnv: "OPENAI_API_KEY",
    }),
    { OPENAI_API_KEY: ` ${secret} ` },
  );
  expect(JSON.stringify(openai).includes(secret)).toBe(false);
  expect(aiApiKey(
    cfg({
      provider: "openai",
      model: "gpt-4o-mini",
      apiKeyEnv: "OPENAI_API_KEY",
    }),
    { OPENAI_API_KEY: secret },
  )).toBe(secret);
  expect(
    errorCode(() =>
      resolveAi(
        cfg({
          provider: "openai",
          model: "gpt-4o-mini",
          apiKeyEnv: "OPENAI_API_KEY",
        }),
        { OPENAI_API_KEY: "   " },
      ),
    ),
  ).toBe("missing-key");

  // A custom local OpenAI-compatible endpoint may run without a key; an
  // Anthropic request always requires one.
  expect(
    resolveAi(
      cfg({
        provider: "openai",
        model: "local-model",
        endpoint: "http://localhost:11434/v1",
      }),
      {},
    ).endpoint,
  ).toBe("http://localhost:11434/v1");
  expect(
    errorCode(() => resolveAi(cfg({ provider: "anthropic", model: "claude" }), {})),
  ).toBe("missing-key");
  const anthropic = resolveAi(
    cfg({
      provider: "anthropic",
      model: "claude-3-5-haiku-latest",
      apiKeyEnv: "ANTHROPIC_API_KEY",
    }),
    { ANTHROPIC_API_KEY: secret },
  );
  expect(anthropic.endpoint).toBe("https://api.anthropic.com");
  expect(JSON.stringify(anthropic).includes(secret)).toBe(false);
});

test("resolveAi rejects unsafe endpoints, disallowed hosts and mismatched providers/keys", () => {
  const base = { provider: "openai" as const, model: "m" };
  for (const endpoint of [
    "ftp://example.com/v1",
    "http://example.com/v1",
    "https://user:pass@example.com/v1",
    "https://example.com/v1?key=1",
    "https://example.com/v1#frag",
    "https://example.com/v1?",
    "https://example.com/v1#",
    "not a url",
    "https://proxy.example/v1",
    "https://api.anthropic.com",
  ]) {
    expect(
      errorCode(() => resolveAi(cfg({ ...base, endpoint }), { OPENAI_API_KEY: "x" })),
    ).toBe("invalid-endpoint");
  }
  expect(
    errorCode(() =>
      resolveAi(
        cfg({ provider: "ollama", model: "m", endpoint: "https://api.openai.com/v1" }),
        {},
      ),
    ),
  ).toBe("invalid-endpoint");
  expect(
    errorCode(() =>
      resolveAi(
        cfg({
          provider: "openai",
          model: "m",
          apiKeyEnv: "ANTHROPIC_API_KEY",
        }),
        { ANTHROPIC_API_KEY: "ak-secret" },
      ),
    ),
  ).toBe("invalid-key-env");
  expect(
    resolveAi(cfg({ ...base, endpoint: "http://127.0.0.1:11434/v1" }), {}).endpoint,
  ).toBe("http://127.0.0.1:11434/v1");
});

test("aiEndpointUrl normalizes each provider's chat endpoint", () => {
  const r = (over: Partial<AiResolved>): AiResolved => ({
    provider: "ollama",
    endpoint: "http://localhost:11434",
    model: "m",
    apiKeyEnv: null,
    timeoutMs: 20000,
    ...over,
  });
  expect(aiEndpointUrl(r({}))).toBe("http://localhost:11434/api/chat");
  expect(aiEndpointUrl(r({ endpoint: "http://localhost:11434/api/" }))).toBe(
    "http://localhost:11434/api/chat",
  );
  expect(
    aiEndpointUrl(
      r({
        provider: "openai",
        endpoint: "https://api.openai.com/v1",
      }),
    ),
  ).toBe("https://api.openai.com/v1/chat/completions");
  expect(
    aiEndpointUrl(
      r({ provider: "openai", endpoint: "https://proxy.example/v1/" }),
    ),
  ).toBe("https://proxy.example/v1/chat/completions");
  expect(
    aiEndpointUrl(
      r({ provider: "anthropic", endpoint: "https://api.anthropic.com" }),
    ),
  ).toBe("https://api.anthropic.com/v1/messages");
  expect(
    aiEndpointUrl(
      r({ provider: "anthropic", endpoint: "https://proxy.example/v1" }),
    ),
  ).toBe("https://proxy.example/v1/messages");
  expect(
    aiEndpointUrl(
      r({
        provider: "ollama",
        endpoint: "http://localhost:11434/api/chat",
      }),
    ),
  ).toBe("http://localhost:11434/api/chat");
  expect(
    aiEndpointUrl(
      r({
        provider: "openai",
        endpoint: "https://api.openai.com/v1/chat/completions",
      }),
    ),
  ).toBe("https://api.openai.com/v1/chat/completions");
});

test("buildAiRequest maps messages and auth headers per provider", () => {
  const messages: AiMessage[] = [
    { role: "system", content: "sys" },
    { role: "user", content: "hi" },
  ];
  const ollama = buildAiRequest(
    {
      provider: "ollama",
      endpoint: "http://localhost:11434",
      model: "llama3.2",
      apiKeyEnv: null,
      timeoutMs: 20000,
    },
    messages,
    null,
  );
  const ollamaBody = JSON.parse(ollama.init.body as string) as Record<string, unknown>;
  expect(ollama.url).toBe("http://localhost:11434/api/chat");
  expect(ollamaBody.stream).toBe(false);
  expect((ollama.init.headers as Record<string, string>).authorization).toBe(undefined);

  const openai = buildAiRequest(
    {
      provider: "openai",
      endpoint: "https://api.openai.com/v1",
      model: "gpt-4o-mini",
      apiKeyEnv: "OPENAI_API_KEY",
      timeoutMs: 20000,
    },
    messages,
    "sk-secret",
  );
  const openaiHeaders = openai.init.headers as Record<string, string>;
  expect(openaiHeaders.authorization).toBe("Bearer sk-secret");
  expect(JSON.parse(openai.init.body as string).messages[1]).toEqual({
    role: "user",
    content: "hi",
  });

  const anthropic = buildAiRequest(
    {
      provider: "anthropic",
      endpoint: "https://api.anthropic.com",
      model: "claude",
      apiKeyEnv: "ANTHROPIC_API_KEY",
      timeoutMs: 20000,
    },
    messages,
    "ak-secret",
  );
  const anthropicHeaders = anthropic.init.headers as Record<string, string>;
  expect(anthropicHeaders["x-api-key"]).toBe("ak-secret");
  expect(anthropicHeaders["anthropic-version"]).toBe("2023-06-01");
  expect(anthropicHeaders.authorization).toBe(undefined);
  const anthropicBody = JSON.parse(anthropic.init.body as string);
  expect(anthropicBody.system).toBe("sys");
  expect(anthropicBody.max_tokens).toBe(512);
  expect(anthropicBody.messages).toEqual([{ role: "user", content: "hi" }]);
});

test("parseAiResponse extracts provider text and bounds size", () => {
  expect(parseAiResponse("ollama", { message: { content: "  hi  " } })).toBe("hi");
  expect(parseAiResponse("ollama", { response: "legacy" })).toBe("legacy");
  expect(parseAiResponse("openai", { choices: [{ message: { content: "ok" } }] })).toBe("ok");
  expect(parseAiResponse("openai", { choices: [{ text: "completion" }] })).toBe("completion");
  expect(
    parseAiResponse("anthropic", {
      content: [
        { type: "text", text: "a" },
        { type: "tool_use", text: "ignored" },
        { type: "text", text: "b" },
      ],
    }),
  ).toBe("ab");
  expect(errorCode(() => parseAiResponse("ollama", {}))).toBe("invalid-response");
  expect(errorCode(() => parseAiResponse("openai", { choices: [] }))).toBe(
    "invalid-response",
  );
  expect(errorCode(() => parseAiResponse("anthropic", { content: [] }))).toBe(
    "invalid-response",
  );
  const long = parseAiResponse("ollama", { message: { content: "x".repeat(AI_MAX_TEXT_CHARS + 50) } });
  expect(long.length).toBe(AI_MAX_TEXT_CHARS + 1);
  expect(long.endsWith("…")).toBe(true);
});

test("isLocalAiConfig only marks loopback endpoints local", () => {
  expect(isLocalAiConfig(cfg({ provider: null }))).toBe(false);
  expect(isLocalAiConfig(cfg({ provider: "ollama", model: "m" }))).toBe(true);
  expect(
    isLocalAiConfig(
      cfg({
        provider: "ollama",
        model: "m",
        endpoint: "https://ollama.example.com",
      }),
    ),
  ).toBe(false);
  expect(
    isLocalAiConfig(
      cfg({
        provider: "openai",
        model: "m",
        endpoint: "http://localhost:11434/v1",
      }),
    ),
  ).toBe(true);
  expect(
    isLocalAiConfig(cfg({ provider: "openai", model: "m" })),
  ).toBe(false);
  expect(aiProviderName("ollama")).toBe("Ollama");
  expect(aiProviderName("openai")).toBe("OpenAI");
  expect(aiProviderName("anthropic")).toBe("Anthropic");
});

test("chatComplete maps transport, HTTP, size and cancellation errors", async () => {
  const config = cfg({
    provider: "ollama",
    model: "llama3.2",
    timeoutMs: 20000,
  });
  let seenRedirect: string | undefined;
  const ok = await chatComplete(config, [{ role: "user", content: "hi" }], {
    fetchImpl: async (_url, init) => {
      seenRedirect = init?.redirect;
      return new Response(JSON.stringify({ message: { content: "hello" } }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    },
  });
  expect(seenRedirect).toBe("error");
  expect(ok).toEqual({ text: "hello", provider: "ollama", model: "llama3.2" });

  await expect(
    chatComplete(config, [{ role: "user", content: "hi" }], {
      fetchImpl: async () => new Response("body secret", { status: 503 }),
    }),
  ).rejects.toMatchObject({ code: "http", status: 503 });

  await expect(
    chatComplete(config, [{ role: "user", content: "hi" }], {
      fetchImpl: async () => {
        const error = new Error("denied") as Error & { code: string };
        error.code = "ERR_ACCESS_DENIED";
        throw error;
      },
    }),
  ).rejects.toMatchObject({ code: "access-denied" });

  await expect(
    chatComplete(config, [{ role: "user", content: "hi" }], {
      fetchImpl: async () => new Response("not json", { status: 200 }),
    }),
  ).rejects.toMatchObject({ code: "invalid-response" });

  await expect(
    chatComplete(config, [{ role: "user", content: "hi" }], {
      fetchImpl: async () =>
        new Response("{}", {
          status: 200,
          headers: { "content-length": String(600 * 1024) },
        }),
    }),
  ).rejects.toMatchObject({ code: "invalid-response" });

  // Chunked bodies without Content-Length are bounded while streaming.
  const chunk = new TextEncoder().encode("x".repeat(128 * 1024));
  const oversized = new Response(
    new ReadableStream<Uint8Array>({
      start(controller) {
        for (let i = 0; i < 5; i += 1) controller.enqueue(chunk);
        controller.close();
      },
    }),
    { status: 200 },
  );
  await expect(
    chatComplete(config, [{ role: "user", content: "hi" }], {
      fetchImpl: async () => oversized,
    }),
  ).rejects.toMatchObject({ code: "invalid-response" });

  const controller = new AbortController();
  controller.abort();
  await expect(
    chatComplete(config, [{ role: "user", content: "hi" }], {
      signal: controller.signal,
      fetchImpl: async () => new Response("{}", { status: 200 }),
    }),
  ).rejects.toMatchObject({ code: "aborted" });
});
