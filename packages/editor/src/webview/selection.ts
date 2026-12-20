import type { EditorState } from "@codemirror/state";

/** Whether a non-empty selection covers part of the range. */
export function selects(state: EditorState, from: number, to: number): boolean {
  return state.selection.ranges.some(
    (range) => !range.empty && range.from <= to && range.to >= from,
  );
}
