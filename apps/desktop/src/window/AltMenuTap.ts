// #region kw:alt-hold-picker
const TAP_MAX_MS = 250;
// #endregion kw:alt-hold-picker

interface AltMenuKeyInput {
  readonly type: string;
  readonly key: string;
  readonly code: string;
  readonly control: boolean;
  readonly shift: boolean;
  readonly meta: boolean;
  readonly isAutoRepeat: boolean;
}

// A hidden title bar also hides the menu bar Alt would reveal off macOS, so a lone Alt tap
// opens the application menu instead. Any other key held with Alt, before or during, is a chord.
export function makeAltMenuTap(open: () => void) {
  const held = new Set<string>();
  let armedCode: string | null = null;
  // #region kw:alt-hold-picker
  let armedAt = 0;
  // #endregion kw:alt-hold-picker
  return {
    onKey(input: AltMenuKeyInput) {
      if (input.type === "keyDown") {
        if (input.isAutoRepeat) {
          // On refocus this can be the first evidence that a key is still down.
          held.add(input.code);
          if (input.code !== armedCode) armedCode = null;
          return;
        }
        const loneAlt =
          input.key === "Alt" && held.size === 0 && !input.control && !input.shift && !input.meta;
        armedCode = loneAlt ? input.code : null;
        // #region kw:alt-hold-picker
        armedAt = performance.now();
        // #endregion kw:alt-hold-picker
        held.add(input.code);
        return;
      }
      if (input.type !== "keyUp") return;
      held.delete(input.code);
      if (input.code === armedCode) {
        armedCode = null;
        // #region kw:alt-hold-picker
        if (performance.now() - armedAt >= TAP_MAX_MS) return;
        // #endregion kw:alt-hold-picker
        open();
      }
    },
    disarm() {
      armedCode = null;
    },
    // Key releases that happen while unfocused never arrive.
    reset() {
      armedCode = null;
      held.clear();
    },
  };
}
