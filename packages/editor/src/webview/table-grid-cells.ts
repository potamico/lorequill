import type { EditorView } from "@codemirror/view";
import { renderPreview } from "../render";
import { escapeCell, tableCells, type CellAddress } from "../table-edit";
import { findTables } from "../table-grid";

/** The cells of a table grid in the page: their addresses, content, and update. */

export const INPUT_CLASS = "cm-lq-cell-input";

/** Where a grid's table starts in the document; the widget may have moved since it was drawn. */
export function tableOf(view: EditorView, grid: HTMLElement): number | undefined {
  const from = view.posAtDOM(grid);
  return findTables(view.state).some((table) => table.from === from) ? from : undefined;
}

export function cellsOf(grid: HTMLElement): HTMLTableCellElement[][] {
  return Array.from(grid.querySelectorAll("tr")).map((row) =>
    Array.from(row.querySelectorAll<HTMLTableCellElement>("th, td")),
  );
}

/**
 * Marks every cell for VS Code's webview context menu (`webview/context` in the extension
 * manifest): the menu shows the table tools that apply to the clicked cell.
 */
export function markCells(grid: HTMLElement): void {
  const rows = cellsOf(grid);
  rows.forEach((cells, row) => {
    cells.forEach((cell, column) => {
      cell.dataset.vscodeContext = JSON.stringify({
        webviewSection: "tableCell",
        tableHeader: row === 0,
        tableFirstRow: row === 1,
        tableLastRow: row === rows.length - 1,
        tableFirstColumn: column === 0,
        tableLastColumn: column === cells.length - 1,
        tableSingleColumn: cells.length === 1,
      });
    });
  });
}

export function addressOf(
  view: EditorView,
  grid: HTMLElement,
  cell: HTMLTableCellElement,
): CellAddress | undefined {
  const table = tableOf(view, grid);
  const row = cellsOf(grid).findIndex((cells) => cells.includes(cell));
  if (table === undefined || row < 0) {
    return undefined;
  }
  return { table, row, column: cell.cellIndex };
}

export function render(source: string): HTMLTableCellElement[][] {
  const template = document.createElement("div");
  // Sanitized by the renderer: no raw HTML, scripts, or remote content (§15).
  template.innerHTML = renderPreview(source);
  return cellsOf(template);
}

/** Shows a cell's rendered content, with the alignment the renderer gave it. */
export function showRendered(cell: HTMLTableCellElement, rendered: HTMLTableCellElement): void {
  cell.innerHTML = rendered.innerHTML;
  showAlignment(cell, rendered);
}

/** Gives a cell the alignment of its column; the renderer sets it as the `align` attribute. */
function showAlignment(cell: HTMLTableCellElement, rendered: HTMLTableCellElement): void {
  const align = rendered.getAttribute("align");
  if (align === null) {
    cell.removeAttribute("align");
  } else {
    cell.setAttribute("align", align);
  }
}

/** The input of a cell that is being edited, if any. */
export function activeInput(cell: Element): HTMLInputElement | null {
  return cell.querySelector<HTMLInputElement>(`input.${INPUT_CLASS}`);
}

/**
 * Brings the grid up to date with its source. Cells keep their DOM where the table's shape is
 * unchanged, so the cell being edited keeps its focus and caret; its text is only replaced when
 * the document changed it from elsewhere, for example by undo.
 */
export function refresh(grid: HTMLElement, source: string): void {
  const rendered = render(source);
  const current = cellsOf(grid);
  const sameShape =
    rendered.length === current.length &&
    rendered.every((row, index) => row.length === current[index]?.length);
  if (!sameShape) {
    grid.innerHTML = renderPreview(source);
    markCells(grid);
    return;
  }
  const texts = tableCells(source);
  current.forEach((row, rowIndex) => {
    row.forEach((cell, column) => {
      const input = activeInput(cell);
      const text = texts[rowIndex]?.[column] ?? "";
      const fresh = rendered[rowIndex]?.[column];
      if (input && document.activeElement === input) {
        if (escapeCell(input.value).trim() !== text) {
          input.value = text;
        }
        if (fresh) {
          showAlignment(cell, fresh);
        }
        return;
      }
      if (fresh) {
        showRendered(cell, fresh);
      }
    });
  });
}
