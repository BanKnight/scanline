import { mount, signal, Text, token, View } from "nsh";
import { Terminal, type TerminalRef } from "nsh/base";
import { Window } from "nsh/desktop";

import { DEFAULT_CONFIG, type AppConfig } from "../settings/config";
import { Button } from "../ui/Button";

/**
 * Shared fixture for the scrollback tests. `scrollback` is an emulator
 * creation parameter in NSH `Terminal` (`props.scrollback.get_untracked()`),
 * so each test entry mounts with the capacity it wants to verify.
 */
export function mountScrollback(initial: Partial<AppConfig>): void {
  const config = signal<AppConfig>({ ...DEFAULT_CONFIG, ...initial });
  const summary = signal("none");
  const rows = signal(0);

  let terminal: TerminalRef | null = null;

  const writeRows = (count: number) => {
    if (terminal === null) return;
    let data = "";
    for (let i = 1; i <= count; i += 1) data += `ROW_${i}\r\n`;
    terminal.write(data);
  };

  const dumpRows = async () => {
    if (terminal === null) return;
    const text = await terminal.text();
    const lines = text.split("\n").filter((line) => line.startsWith("ROW_"));
    summary.set(`${lines.length}:${lines[0] ?? "-"}:${lines[lines.length - 1] ?? "-"}`);
  };

  function ScrollbackFixture() {
    return (
      <Window
        id="main"
        title="Scrollback"
        defaultSize={{ width: 800, height: 500 }}
        titleBar={{ style: "hidden", height: 36 }}
      >
        <View class="flex-1 flex-col bg-base">
          <View class="flex-1 min-h-0">
            <Terminal
              class="flex-1"
              testID="scroll-terminal"
              readOnly
              ref={(ref) => {
                terminal = ref;
              }}
              scrollback={config().scrollback ?? token("scrollback-default")}
              fontSize={token("term-font-size")}
              lineHeight={token("term-line-height")}
              onResize={(event) => rows.set(event.rows)}
            />
          </View>
          <View class="shrink-0 flex-row gap-1 p-1">
            <Button
              label="write 300"
              testID="write-300"
              size="sm"
              onPress={() => writeRows(300)}
            />
            <Button
              label="write 1200"
              testID="write-1200"
              size="sm"
              onPress={() => writeRows(1200)}
            />
            <Button
              label="dump"
              testID="dump"
              size="sm"
              onPress={() => {
                void dumpRows();
              }}
            />
          </View>
          <Text testID="summary">{summary()}</Text>
          <Text testID="rows">{`${rows()}`}</Text>
        </View>
      </Window>
    );
  }

  mount(() => <ScrollbackFixture />);
}
