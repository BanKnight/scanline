import { mount, signal, Text, View } from "nsh";
import { Window } from "nsh/desktop";

import { Button } from "./Button";
import { IconButton } from "./IconButton";

function ControlsFixture() {
  const pressed = signal("none");
  return (
    <Window id="main">
      <View class="flex-1 gap-2 bg-base p-3 text-ink-1">
        <Button
          label="Run"
          variant="primary"
          icon="terminal"
          testID="run-button"
          onPress={() => pressed.set("button")}
        />
        <IconButton
          label="New session"
          icon="terminal"
          variant="secondary"
          onPress={() => pressed.set("icon")}
        />
        <Text testID="pressed">{pressed()}</Text>
      </View>
    </Window>
  );
}

mount(() => <ControlsFixture />);
