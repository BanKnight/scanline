import { mount, token } from "nsh";
import { Window } from "nsh/desktop";

import { TerminalScreen } from "./terminal/TerminalScreen";

mount(() => (
  <Window
    id="main"
    title="Scanline"
    defaultSize={{ width: token("stage-w"), height: token("stage-h") }}
    titleBar={{ style: "hidden", height: token("captionbar-h") }}
  >
    <TerminalScreen />
  </Window>
));
