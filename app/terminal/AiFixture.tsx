import { mount, signal, View } from "nsh";
import { Window } from "nsh/desktop";

import {
  DEFAULT_AI_CONFIG,
  DEFAULT_CONFIG,
  type AiConfig,
  type AppConfig,
} from "../settings/config";
import { Button } from "../ui/Button";
import { TerminalScreen } from "./TerminalScreen";

const config = signal<AppConfig>({
  ...DEFAULT_CONFIG,
  ai: { ...DEFAULT_AI_CONFIG },
  snippets: [
    {
      id: "greet",
      name: "Greet",
      command: "echo hello {{name}}",
      defaults: { name: "world" },
    },
    {
      id: "show",
      name: "Show files",
      command: "ls -la",
      defaults: {},
    },
    {
      id: "hello",
      name: "Echo hello",
      command: "echo SNIPPET_$((40+2))",
      defaults: {},
    },
    {
      id: "touch",
      name: "Touch path",
      command: "printf 'TOUCHED_%s\\n' {{path}}",
      defaults: {},
    },
  ],
});

function setAi(ai: Partial<AiConfig>) {
  config.update((current) => ({
    ...current,
    ai: { ...DEFAULT_AI_CONFIG, ...ai },
  }));
}

function AiFixture() {
  return (
    <Window
      id="main"
      title="Scanline"
      defaultSize={{ width: 1240, height: 710 }}
      titleBar={{ style: "hidden", height: 36 }}
    >
      <View class="flex-1 flex-row">
        <View class="w-[138px] shrink-0 flex-col gap-1 border-r border-sep bg-elevated p-2">
          <Button
            label="ollama"
            size="sm"
            testID="fixture-ollama"
            onPress={() =>
              setAi({ provider: "ollama", model: "llama3.2" })
            }
          />
          <Button
            label="unconfigured"
            size="sm"
            testID="fixture-unconfigured"
            onPress={() => setAi({})}
          />
          <Button
            label="remote"
            size="sm"
            testID="fixture-remote"
            onPress={() =>
              setAi({
                provider: "openai",
                model: "gpt-4o-mini",
                apiKeyEnv: "OPENAI_API_KEY",
              })
            }
          />
          <Button
            label="no explain"
            size="sm"
            testID="fixture-no-explain"
            onPress={() =>
              setAi({ provider: "ollama", model: "llama3.2", explain: false })
            }
          />
          <Button
            label="ghost off"
            size="sm"
            testID="fixture-ghost-off"
            onPress={() =>
              setAi({
                provider: "ollama",
                model: "llama3.2",
                ghostCompletion: false,
              })
            }
          />
        </View>
        <TerminalScreen config={config} />
      </View>
    </Window>
  );
}

mount(() => <AiFixture />);
