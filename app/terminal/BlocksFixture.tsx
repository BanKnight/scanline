import { cleanup, mount, signal, Text, View } from "nsh";
import { Window } from "nsh/desktop";
import { Pty } from "scanline-native";

import { Button } from "../ui/Button";
import { OutputPipeline } from "./pump";
import { BASH_INTEGRATION_RC } from "./shell";

const result = signal("idle");
const encoder = new TextEncoder();

async function runIntegration() {
  result.set("running");
  const pty = new Pty();
  const pipeline = new OutputPipeline();
  try {
    // Headless test fixtures have no data directory and no `fs.write`, so let
    // bash create a private (0700) HOME and rc before becoming interactive.
    const root = `/tmp/scanline-blocks-${Date.now()}-${Math.floor(Math.random() * 1_000_000)}`;
    // Exercises the user config path: an array PROMPT_COMMAND whose first
    // entry prints text (must stay outside blocks/prompt) and second entry
    // changes PS1 (must survive the integration marker).
    const bashrc =
      `PROMPT_COMMAND=('printf "USER_PROMPT_ONE\\n"' 'PS1="USER_PROMPT_TWO$ "')\n`;
    pty.spawn(
      "/bin/bash",
      [
        "-c",
        'umask 077; mkdir -m 700 "$1" && printf %s "$4" > "$1/.bashrc" && printf %s "$3" > "$2" && exec env HOME="$1" /bin/bash --rcfile "$2" -i',
        "scanline-test",
        root,
        `${root}/bash.rc`,
        BASH_INTEGRATION_RC,
        bashrc,
      ],
      { TERM: "xterm-256color", HOME: "/tmp" },
      80,
      24,
    );
    pty.write(encoder.encode("printf 'BLOCK_A\\n'\n"));
    pty.write(encoder.encode("sh -c 'exit 42'\n"));
    pty.write(encoder.encode("printf '\\033[31mRED\\033[0m\\n'\n"));
    const timer = setTimeout(() => pty.close(), 15000);
    try {
      while (pipeline.blocks.blocks.filter((block) => block.state === "done").length < 3) {
        const chunk = await pty.nextOutput();
        if (chunk.length === 0) break;
        pipeline.push(chunk);
      }
    } finally {
      clearTimeout(timer);
    }
    const blocks = pipeline.blocks.blocks
      .filter((block) => block.state === "done")
      .map((block) => ({
        prompt: block.prompt,
        command: block.command,
        output: block.output,
        exitCode: block.exitCode,
      }));
    result.set(JSON.stringify(blocks));
  } catch (cause) {
    result.set(`error=${cause instanceof Error ? cause.message : String(cause)}`);
  } finally {
    pty.close();
  }
}

function BlocksFixture() {
  cleanup(() => {});

  return (
    <Window
      id="main"
      title="Blocks"
      defaultSize={{ width: 800, height: 500 }}
      titleBar={{ style: "hidden", height: 36 }}
    >
      <View class="flex-1 flex-col bg-base gap-2 p-2">
        <Button
          label="run integration"
          testID="run"
          size="sm"
          onPress={() => {
            void runIntegration();
          }}
        />
        <Text testID="result">{result()}</Text>
      </View>
    </Window>
  );
}

mount(() => <BlocksFixture />);
