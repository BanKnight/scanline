// BYOK AI client: one small transport for Ollama, OpenAI-compatible endpoints
// and Anthropic. Keys are read from a small allowlisted set of environment
// variables (never from scanline.toml); request errors never include the key
// or response bodies.

import {
  AI_PROVIDER_KINDS,
  apiKeyEnvAllowedForProvider,
  isAllowedAiEndpointHost,
  isLoopbackHost,
  type AiConfig,
  type AiProviderKind,
} from "../settings/config";

export type AiErrorCode =
  | "unconfigured"
  | "missing-model"
  | "missing-key"
  | "invalid-key-env"
  | "invalid-endpoint"
  | "network"
  | "access-denied"
  | "http"
  | "timeout"
  | "aborted"
  | "invalid-response";

export class AiError extends Error {
  readonly code: AiErrorCode;
  readonly status: number;

  constructor(code: AiErrorCode, message: string, status = 0) {
    super(message);
    this.name = "AiError";
    this.code = code;
    this.status = status;
  }
}

export interface AiMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface AiResolved {
  provider: AiProviderKind;
  endpoint: string;
  model: string;
  apiKeyEnv: string | null;
  timeoutMs: number;
}

export interface AiEnv {
  readonly [name: string]: string | undefined;
}

export interface AiCompletion {
  text: string;
  provider: AiProviderKind;
  model: string;
}

export const AI_DEFAULT_ENDPOINTS: Readonly<Record<AiProviderKind, string>> = {
  ollama: "http://localhost:11434",
  openai: "https://api.openai.com/v1",
  anthropic: "https://api.anthropic.com",
};

export const AI_MAX_RESPONSE_BYTES = 128 * 1024;
export const AI_MAX_TEXT_CHARS = 16_000;
export const AI_ANTHROPIC_MAX_TOKENS = 512;

function isProviderKind(value: unknown): value is AiProviderKind {
  return (
    typeof value === "string" &&
    (AI_PROVIDER_KINDS as readonly string[]).includes(value)
  );
}

function normalizeEndpoint(raw: string, provider: AiProviderKind): string {
  const value = raw.trim().replace(/\/+$/u, "");
  if (value.includes("?") || value.includes("#")) {
    throw new AiError("invalid-endpoint", "Endpoint must not include a query or fragment");
  }
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new AiError("invalid-endpoint", "Endpoint must be a valid URL");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new AiError("invalid-endpoint", "Endpoint must use https (or http on localhost)");
  }
  if (url.username !== "" || url.password !== "") {
    throw new AiError("invalid-endpoint", "Endpoint must not include credentials");
  }
  if (url.search !== "" || url.hash !== "") {
    throw new AiError("invalid-endpoint", "Endpoint must not include a query or fragment");
  }
  if (url.protocol === "http:" && !isLoopbackHost(url.hostname)) {
    throw new AiError("invalid-endpoint", "Plain http is only allowed for localhost");
  }
  if (value.length > 512) {
    throw new AiError("invalid-endpoint", "Endpoint is too long");
  }
  if (!isAllowedAiEndpointHost(url.hostname, provider)) {
    throw new AiError(
      "invalid-endpoint",
      "Endpoint host is not allowed for this provider by the app's network capabilities",
    );
  }
  return value;
}

/** The key variable and value for a provider, with no secret in the error. */
function readApiKey(
  config: AiConfig,
  provider: AiProviderKind,
  endpoint: string,
  env: AiEnv,
): { apiKeyEnv: string | null; apiKey: string | null } {
  const apiKeyEnv =
    config.apiKeyEnv !== null && config.apiKeyEnv.trim().length > 0
      ? config.apiKeyEnv.trim()
      : null;
  if (apiKeyEnv !== null && !apiKeyEnvAllowedForProvider(apiKeyEnv, provider)) {
    throw new AiError("invalid-key-env", "api_key_env is not valid for this provider");
  }
  if (apiKeyEnv === null) {
    if (provider === "anthropic") {
      throw new AiError("missing-key", "Anthropic requires api_key_env");
    }
    if (
      provider === "openai" &&
      new URL(endpoint).hostname.toLowerCase() === "api.openai.com"
    ) {
      throw new AiError("missing-key", "OpenAI requires api_key_env");
    }
    return { apiKeyEnv: null, apiKey: null };
  }
  const value = env[apiKeyEnv];
  const apiKey = typeof value === "string" ? value.trim() : "";
  if (apiKey.length === 0) {
    throw new AiError("missing-key", `Environment variable ${apiKeyEnv} is not set`);
  }
  return { apiKeyEnv, apiKey };
}

function resolveAiWithKey(
  config: AiConfig,
  env: AiEnv,
): { resolved: AiResolved; apiKey: string | null } {
  if (config.provider === null) {
    throw new AiError("unconfigured", "No AI provider is configured");
  }
  if (!isProviderKind(config.provider)) {
    throw new AiError("invalid-endpoint", "Unknown AI provider");
  }
  const provider = config.provider;
  const model = config.model?.trim() ?? "";
  if (model.length === 0) {
    throw new AiError("missing-model", "No AI model is configured");
  }
  const endpoint = normalizeEndpoint(
    config.endpoint ?? AI_DEFAULT_ENDPOINTS[provider],
    provider,
  );
  const { apiKey } = readApiKey(config, provider, endpoint, env);
  return {
    resolved: {
      provider,
      endpoint,
      model,
      apiKeyEnv: config.apiKeyEnv?.trim() || null,
      timeoutMs: config.timeoutMs,
    },
    apiKey,
  };
}

/**
 * Resolves a validated `[ai]` config into a request target. `apiKey` is kept
 * out of this object so callers and diagnostics cannot accidentally log it.
 */
export function resolveAi(
  config: AiConfig,
  env: AiEnv = process.env as unknown as AiEnv,
): AiResolved {
  return resolveAiWithKey(config, env).resolved;
}

/** Reads the key at call time; kept separate from resolved request metadata. */
export function aiApiKey(
  config: AiConfig,
  env: AiEnv = process.env as unknown as AiEnv,
): string | null {
  if (config.provider === null) return null;
  return resolveAiWithKey(config, env).apiKey;
}

function trimEndSlash(value: string): string {
  return value.replace(/\/+$/u, "");
}

/** The provider's chat-completions endpoint for a configured base URL. */
export function aiEndpointUrl(resolved: AiResolved): string {
  const base = trimEndSlash(resolved.endpoint);
  const path = new URL(base).pathname.replace(/\/+$/u, "");
  if (resolved.provider === "ollama") {
    if (path.endsWith("/api/chat")) return base;
    return path.endsWith("/api") ? `${base}/chat` : `${base}/api/chat`;
  }
  if (resolved.provider === "openai") {
    if (path.endsWith("/chat/completions")) return base;
    if (path === "" || path === "/") return `${base}/v1/chat/completions`;
    return `${base}/chat/completions`;
  }
  // Anthropic: accept either the origin or a base ending in /v1.
  if (path.endsWith("/v1/messages")) return base;
  if (path.endsWith("/v1")) return `${base}/messages`;
  return `${base}/v1/messages`;
}

/** Builds the request for a resolved provider; exported for tests. */
export function buildAiRequest(
  resolved: AiResolved,
  messages: readonly AiMessage[],
  apiKey: string | null,
): { url: string; init: RequestInit } {
  const url = aiEndpointUrl(resolved);
  const headers: Record<string, string> = {
    "content-type": "application/json",
  };
  if (resolved.provider === "anthropic") {
    // Anthropic keys are required by resolveAi/aiApiKey; keep the header
    // present only when a key is passed so tests can check redaction.
    if (apiKey !== null) headers["x-api-key"] = apiKey;
    headers["anthropic-version"] = "2023-06-01";
    const system = messages
      .filter((message) => message.role === "system")
      .map((message) => message.content)
      .join("\n\n");
    const chat = messages
      .filter((message) => message.role !== "system")
      .map((message) => ({ role: message.role, content: message.content }));
    const body: Record<string, unknown> = {
      model: resolved.model,
      max_tokens: AI_ANTHROPIC_MAX_TOKENS,
      messages: chat.length > 0 ? chat : [{ role: "user", content: "" }],
    };
    if (system.length > 0) body.system = system;
    return {
      url,
      init: { method: "POST", headers, body: JSON.stringify(body) },
    };
  }
  if (apiKey !== null) headers.authorization = `Bearer ${apiKey}`;
  const body = {
    model: resolved.model,
    messages: messages.map((message) => ({
      role: message.role,
      content: message.content,
    })),
    stream: false,
  };
  return {
    url,
    init: { method: "POST", headers, body: JSON.stringify(body) },
  };
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null
    ? (value as Record<string, unknown>)
    : null;
}

function trimResult(text: string): string {
  const trimmed = text.trim();
  if (trimmed.length === 0) {
    throw new AiError("invalid-response", "The AI response was empty");
  }
  if (trimmed.length <= AI_MAX_TEXT_CHARS) return trimmed;
  let end = AI_MAX_TEXT_CHARS;
  const code = trimmed.charCodeAt(end - 1);
  if (code >= 0xd800 && code <= 0xdbff) end -= 1;
  return `${trimmed.slice(0, end)}…`;
}

/** Extracts assistant text from each provider's documented response shape. */
export function parseAiResponse(provider: AiProviderKind, data: unknown): string {
  const root = asRecord(data);
  if (root === null) {
    throw new AiError("invalid-response", "The AI response was not an object");
  }
  if (provider === "ollama") {
    const message = asRecord(root.message);
    if (message !== null && typeof message.content === "string") {
      return trimResult(message.content);
    }
    if (typeof root.response === "string") return trimResult(root.response);
    throw new AiError("invalid-response", "The Ollama response had no message content");
  }
  if (provider === "openai") {
    const choices = root.choices;
    if (!Array.isArray(choices) || choices.length === 0) {
      throw new AiError("invalid-response", "The OpenAI response had no choices");
    }
    const first = asRecord(choices[0]);
    const message = first === null ? null : asRecord(first.message);
    if (message !== null && typeof message.content === "string") {
      return trimResult(message.content);
    }
    if (first !== null && typeof first.text === "string") {
      return trimResult(first.text);
    }
    throw new AiError("invalid-response", "The OpenAI response had no content");
  }
  const content = root.content;
  if (!Array.isArray(content)) {
    throw new AiError("invalid-response", "The Anthropic response had no content");
  }
  let text = "";
  for (const block of content) {
    const item = asRecord(block);
    if (item !== null && item.type === "text" && typeof item.text === "string") {
      text += item.text;
    }
  }
  if (text.length === 0) {
    throw new AiError("invalid-response", "The Anthropic response had no text");
  }
  return trimResult(text);
}

function errorCode(cause: unknown): string {
  if (typeof cause !== "object" || cause === null) return "";
  const code = (cause as { code?: unknown }).code;
  return typeof code === "string" ? code : "";
}

function isAbortError(cause: unknown): boolean {
  if (typeof cause !== "object" || cause === null) return false;
  const name = (cause as { name?: unknown }).name;
  return name === "AbortError";
}

export interface AiCallOptions {
  /** Caller cancellation (stale result, panel closed, Esc). */
  signal?: AbortSignal | null;
  /** Injectable env for pure tests; defaults to the app's allowlisted env. */
  env?: AiEnv;
  /** Injectable transport for pure tests; defaults to global `fetch`. */
  fetchImpl?: typeof fetch;
}

/**
 * Reads a response body as UTF-8 while enforcing the byte limit on every
 * chunk, so a chunked response with no Content-Length cannot exhaust memory.
 */
async function readBoundedBody(response: Response): Promise<string> {
  const body = response.body;
  if (body === null) return "";
  const reader = body.getReader();
  const decoder = new TextDecoder("utf-8");
  let total = 0;
  const parts: string[] = [];
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value === undefined) continue;
      total += value.byteLength;
      if (total > AI_MAX_RESPONSE_BYTES) {
        try {
          await reader.cancel();
        } catch {
          // Best effort; the size error is the result.
        }
        throw new AiError("invalid-response", "The AI response was too large");
      }
      const decoded = decoder.decode(value, { stream: true });
      if (decoded.length > 0) parts.push(decoded);
    }
    const tail = decoder.decode();
    if (tail.length > 0) parts.push(tail);
    return parts.length === 1 ? parts[0]! : parts.join("");
  } finally {
    try {
      reader.releaseLock();
    } catch {
      // Already released after cancel/error.
    }
  }
}

/** One non-streaming chat completion over the configured provider. */
export async function chatComplete(
  config: AiConfig,
  messages: readonly AiMessage[],
  options: AiCallOptions = {},
): Promise<AiCompletion> {
  const env = options.env ?? (process.env as unknown as AiEnv);
  const { resolved, apiKey } = resolveAiWithKey(config, env);
  const { url, init } = buildAiRequest(resolved, messages, apiKey);
  const controller = new AbortController();
  let timedOut = false;
  const timeoutMs = Math.max(1_000, Math.min(120_000, resolved.timeoutMs));
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  const external = options.signal ?? null;
  const onAbort = () => controller.abort();
  if (external !== null) {
    if (external.aborted) {
      clearTimeout(timer);
      throw new AiError("aborted", "Request cancelled");
    }
    external.addEventListener("abort", onAbort);
  }

  try {
    let response: Response;
    try {
      const fetcher = options.fetchImpl ?? fetch;
      response = await fetcher(url, {
        ...init,
        redirect: "error",
        signal: controller.signal,
      });
    } catch (cause) {
      if (external?.aborted) throw new AiError("aborted", "Request cancelled");
      if (timedOut || isAbortError(cause)) {
        throw new AiError("timeout", "Request timed out");
      }
      if (errorCode(cause) === "ERR_ACCESS_DENIED") {
        throw new AiError("access-denied", "Network access was denied by capabilities");
      }
      throw new AiError("network", "Network request failed");
    }

    if (!response.ok) {
      // Do not buffer error bodies: they are untrusted and never displayed.
      try {
        await response.body?.cancel();
      } catch {
        // Best effort; some transports have no cancellable body.
      }
      throw new AiError("http", `AI provider returned HTTP ${response.status}`, response.status);
    }
    const lengthHeader = response.headers.get("content-length");
    if (lengthHeader !== null) {
      const length = Number(lengthHeader);
      if (Number.isFinite(length) && length > AI_MAX_RESPONSE_BYTES) {
        try {
          await response.body?.cancel();
        } catch {
          // Best effort.
        }
        throw new AiError("invalid-response", "The AI response was too large");
      }
    }
    let text: string;
    try {
      text = await readBoundedBody(response);
    } catch (cause) {
      if (cause instanceof AiError) throw cause;
      if (external?.aborted) throw new AiError("aborted", "Request cancelled");
      if (timedOut || isAbortError(cause)) {
        throw new AiError("timeout", "Request timed out");
      }
      throw new AiError("network", "Network response failed");
    }
    let data: unknown;
    try {
      data = JSON.parse(text);
    } catch {
      throw new AiError("invalid-response", "The AI response was not JSON");
    }
    const content = parseAiResponse(resolved.provider, data);
    return { text: content, provider: resolved.provider, model: resolved.model };
  } finally {
    clearTimeout(timer);
    external?.removeEventListener("abort", onAbort);
  }
}

/** Local display name for a provider (UI localizes its own labels). */
export function aiProviderName(provider: AiProviderKind): string {
  if (provider === "ollama") return "Ollama";
  if (provider === "openai") return "OpenAI";
  return "Anthropic";
}

/** Whether the configured endpoint stays on loopback (local inference). */
export function isLocalAiConfig(ai: AiConfig): boolean {
  if (ai.provider === null) return false;
  if (ai.endpoint === null || ai.endpoint.trim().length === 0) {
    return ai.provider === "ollama";
  }
  try {
    return isLoopbackHost(new URL(ai.endpoint.trim()).hostname);
  } catch {
    return false;
  }
}
