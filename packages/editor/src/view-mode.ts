/** View modes of §8: `Edit`, `Both`, and `Preview`. */
export type ViewMode = "edit" | "both" | "view";
export const VIEW_MODES: readonly ViewMode[] = ["edit", "both", "view"];

/** Below this width, `Both` falls back to `Edit` (§8). */
const MIN_BOTH_WIDTH = 640;

/** The mode in the webview state of an earlier session; `Edit` if there is none. */
export function readViewMode(state: unknown): ViewMode {
  const mode =
    typeof state === "object" && state !== null && "viewMode" in state ? state.viewMode : undefined;
  return VIEW_MODES.find((candidate) => candidate === mode) ?? "edit";
}

/** The mode that is shown for the chosen `mode` in a window of `width` pixels. */
export function effectiveViewMode(mode: ViewMode, width: number): ViewMode {
  return mode === "both" && width < MIN_BOTH_WIDTH ? "edit" : mode;
}
