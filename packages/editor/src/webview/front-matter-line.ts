import { type EditorState, RangeSetBuilder, StateField } from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView, WidgetType } from "@codemirror/view";
import { findFrontMatter } from "@lorequill/markdown/front-matter";

class FrontMatterWidget extends WidgetType {
  constructor(
    private readonly label: string,
    private readonly onActivate: () => void,
  ) {
    super();
  }
  override eq(other: FrontMatterWidget): boolean {
    return other.label === this.label;
  }
  toDOM(): HTMLElement {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "cm-lq-front-matter";
    button.textContent = this.label;
    button.addEventListener("mousedown", (event) => {
      event.preventDefault();
      this.onActivate();
    });
    return button;
  }
  override ignoreEvent(): boolean {
    return false;
  }
}

/** The front matter range in CodeMirror offsets, without the line break after the closing line. */
function frontMatterRange(state: EditorState): { from: number; to: number } | undefined {
  const block = findFrontMatter(state.doc.toString());
  if (!block) {
    return undefined;
  }
  const to = state.doc.lineAt(Math.max(block.start, block.end - 1)).to;
  return { from: state.doc.lineAt(block.start).from, to };
}

/** Hides the front matter behind a compact line; it stays in the document. */
export function frontMatterField(label: string, onActivate: () => void): StateField<DecorationSet> {
  const widget = Decoration.replace({
    widget: new FrontMatterWidget(label, onActivate),
    block: true,
  });
  const build = (state: EditorState): DecorationSet => {
    const range = frontMatterRange(state);
    const builder = new RangeSetBuilder<Decoration>();
    if (range) {
      builder.add(range.from, range.to, widget);
    }
    return builder.finish();
  };
  return StateField.define<DecorationSet>({
    create: build,
    update: (decorations, transaction) =>
      transaction.docChanged ? build(transaction.state) : decorations,
    provide: (field) => [
      EditorView.decorations.from(field),
      EditorView.atomicRanges.of((view) => view.state.field(field)),
    ],
  });
}
