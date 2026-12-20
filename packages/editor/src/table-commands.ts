import type { EditorState, TransactionSpec } from "@codemirror/state";
import { TABLE_COMMANDS, type TableCommand } from "./protocol";
import {
  alignColumn,
  deleteColumn,
  deleteRow,
  deleteTable,
  formatTable,
  insertColumn,
  insertRow,
  moveColumn,
  moveRow,
} from "./table-edit";

/** An edit of the text at the cursor; `undefined` when it does not apply there. */
export type EditCommand = (state: EditorState) => TransactionSpec | undefined;

export function isTableCommand(command: string): command is TableCommand {
  return (TABLE_COMMANDS as readonly string[]).includes(command);
}

/** What each table tool does; `undefined` where it does not apply. */
export const TABLE_ACTIONS: Readonly<Record<TableCommand, EditCommand>> = {
  tableInsertRowAbove: (state) => insertRow(state, "above"),
  tableInsertRowBelow: (state) => insertRow(state, "below"),
  tableDeleteRow: deleteRow,
  tableInsertColumnLeft: (state) => insertColumn(state, "left"),
  tableInsertColumnRight: (state) => insertColumn(state, "right"),
  tableDeleteColumn: deleteColumn,
  tableAlignLeft: (state) => alignColumn(state, "left"),
  tableAlignCenter: (state) => alignColumn(state, "center"),
  tableAlignRight: (state) => alignColumn(state, "right"),
  tableMoveRowUp: (state) => moveRow(state, "up"),
  tableMoveRowDown: (state) => moveRow(state, "down"),
  tableMoveColumnLeft: (state) => moveColumn(state, "left"),
  tableMoveColumnRight: (state) => moveColumn(state, "right"),
  tableFormat: formatTable,
  tableDelete: deleteTable,
};

/** The table tools, in the order and groups of the menu. */
export const TABLE_MENU: readonly (readonly TableCommand[])[] = [
  ["tableInsertRowAbove", "tableInsertRowBelow", "tableDeleteRow"],
  ["tableInsertColumnLeft", "tableInsertColumnRight", "tableDeleteColumn"],
  ["tableMoveRowUp", "tableMoveRowDown", "tableMoveColumnLeft", "tableMoveColumnRight"],
  ["tableAlignLeft", "tableAlignCenter", "tableAlignRight"],
  ["tableFormat", "tableDelete"],
];
