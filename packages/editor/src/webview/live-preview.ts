import { syntaxTree } from "@codemirror/language";
import { type EditorState, RangeSetBuilder, StateField } from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView } from "@codemirror/view";
import { findTables, type TableBlock } from "../table-grid";
import { frontMatterField } from "./front-matter-line";
import { inlineImages } from "./inline-images";
import { inlinePreview } from "./inline-preview";
import { selects } from "./selection";
import { enterTable, TableGridWidget } from "./table-grid-view";

/**
 * Basic live preview (specification §8): Markdown syntax is hidden outside the cursor
 * (`inline-preview.ts`), tables are shown as editable grids, local images below their lines
 * (`inline-images.ts`), and the front matter is hidden behind a compact line. Decorations only change the display: the document text is never modified.
 */

interface TableGrid {
  readonly tables: readonly TableBlock[];
  readonly decorations: DecorationSet;
}

/**
 * Shows each top-level table as an editable grid (`table-grid-view`). Only a selection that
 * covers part of a table, such as a search match, shows its source. Block widgets must come from
 * a state field. The table list is kept between cursor moves, so moving the cursor costs no tree
 * walk.
 */
function tableGrid(onOpenLink: (target: string) => void): StateField<TableGrid> {
  const build = (state: EditorState, tables: readonly TableBlock[]): TableGrid => {
    const builder = new RangeSetBuilder<Decoration>();
    for (const table of tables) {
      if (!selects(state, table.from, table.to)) {
        const widget = new TableGridWidget(
          state.sliceDoc(table.from, table.to),
          table.cells.length,
          onOpenLink,
        );
        builder.add(table.from, table.to, Decoration.replace({ widget, block: true }));
      }
    }
    return { tables, decorations: builder.finish() };
  };
  return StateField.define<TableGrid>({
    create: (state) => build(state, findTables(state)),
    update: (value, transaction) => {
      if (
        transaction.docChanged ||
        syntaxTree(transaction.startState) !== syntaxTree(transaction.state)
      ) {
        return build(transaction.state, findTables(transaction.state));
      }
      return transaction.selection ? build(transaction.state, value.tables) : value;
    },
    provide: (field) => EditorView.decorations.from(field, (value) => value.decorations),
  });
}

/**
 * All live-preview extensions; the `Source` toggle removes them. The `cm-lq-preview` class
 * switches the editor to the reading layout (proportional font, text column, block styles), and
 * prose always wraps, independent of the `editor.wordWrap` setting that applies to source mode.
 */
export function livePreview(
  frontMatterLabel: string,
  onFrontMatter: () => void,
  onOpenLink: (target: string) => void,
) {
  return [
    EditorView.editorAttributes.of({ class: "cm-lq-preview" }),
    EditorView.lineWrapping,
    inlinePreview,
    tableGrid(onOpenLink),
    inlineImages,
    enterTable,
    frontMatterField(frontMatterLabel, onFrontMatter),
  ];
}
