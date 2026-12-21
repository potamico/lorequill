import { syntaxTree } from "@codemirror/language";
import { type EditorState, RangeSetBuilder, StateEffect, StateField } from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView, WidgetType } from "@codemirror/view";
import { imageSource, type ImageContext } from "../image-source";

/**
 * Images shown in `Edit`, below the line of their Markdown. They load like
 * the images of the preview: only from inside the content root, never from the network. The text
 * is never changed; the Markdown of an image stays editable on its line.
 */

/** Where the page lies; set from the host's `init` and `context` messages. */
export const setImageContext = StateEffect.define<ImageContext>();

/** The page's place for its images. It is part of the editor in every mode. */
export const imageContext = StateField.define<ImageContext>({
  create: () => ({}),
  update: (value, transaction) => {
    for (const effect of transaction.effects) {
      if (effect.is(setImageContext)) {
        return effect.value;
      }
    }
    return value;
  },
});

interface ShownImage {
  readonly src: string;
  readonly alt: string;
  /** Where the image's Markdown starts: a click on the image puts the cursor there. */
  readonly at: number;
}

/** The images of one line, shown below it. */
class ImagesWidget extends WidgetType {
  constructor(readonly images: readonly ShownImage[]) {
    super();
  }

  /** The images as compared between updates: their sources and alt texts, not their places. */
  private get key(): string {
    return JSON.stringify(this.images.map(({ src, alt }) => [src, alt]));
  }

  override eq(other: ImagesWidget): boolean {
    return other.key === this.key;
  }

  override updateDOM(dom: HTMLElement): boolean {
    // Same images at another place after an edit above: only the click targets move.
    if (dom.childElementCount !== this.images.length) {
      return false;
    }
    this.images.forEach((image, index) => {
      const element = dom.children[index];
      if (element instanceof HTMLElement) {
        element.dataset.at = String(image.at);
      }
    });
    return true;
  }

  override get estimatedHeight(): number {
    return 200;
  }

  toDOM(view: EditorView): HTMLElement {
    const block = document.createElement("div");
    block.className = "cm-lq-images";
    block.setAttribute("aria-hidden", "true");
    for (const image of this.images) {
      const element = document.createElement("img");
      element.className = "cm-lq-image";
      element.alt = image.alt;
      element.title = image.alt;
      element.draggable = false;
      element.dataset.at = String(image.at);
      element.addEventListener("load", () => {
        view.requestMeasure();
      });
      element.addEventListener("error", () => {
        element.replaceWith(missing(image.alt));
        view.requestMeasure();
      });
      element.src = image.src;
      block.append(element);
    }
    block.addEventListener("mousedown", (event) => {
      const target = event.target instanceof HTMLElement ? event.target : undefined;
      const at = Number(target?.dataset.at);
      if (Number.isInteger(at) && at >= 0 && at <= view.state.doc.length) {
        event.preventDefault();
        view.dispatch({ selection: { anchor: at } });
        view.focus();
      }
    });
    return block;
  }

  override ignoreEvent(): boolean {
    return false;
  }
}

/** Shown for an image file that does not load, as in the preview. */
function missing(alt: string): HTMLElement {
  const element = document.createElement("span");
  element.className = "cm-lq-image-missing";
  const icon = document.createElement("span");
  icon.className = "codicon codicon-file-media";
  icon.setAttribute("aria-hidden", "true");
  element.append(icon, document.createTextNode(alt === "" ? "" : ` ${alt}`));
  return element;
}

/** The local images of the page, grouped by the line that contains them. */
function findImages(state: EditorState, context: ImageContext): Map<number, ShownImage[]> {
  const lines = new Map<number, ShownImage[]>();
  syntaxTree(state).iterate({
    enter: (node) => {
      if (node.name === "Table" || node.name === "FencedCode" || node.name === "CodeBlock") {
        return false;
      }
      if (node.name !== "Image") {
        return undefined;
      }
      const url = node.node.getChild("URL");
      const src = url ? imageSource(context, state.sliceDoc(url.from, url.to)) : undefined;
      if (src !== undefined) {
        const marks = node.node.getChildren("LinkMark");
        const altFrom = marks[0]?.to ?? node.from;
        const altTo = marks[1]?.from ?? altFrom;
        const line = state.doc.lineAt(node.to).to;
        const images = lines.get(line) ?? [];
        images.push({ src, alt: state.sliceDoc(altFrom, altTo), at: node.from });
        lines.set(line, images);
      }
      return false;
    },
  });
  return lines;
}

function build(state: EditorState): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>();
  const context = state.field(imageContext, false) ?? {};
  for (const [line, images] of findImages(state, context)) {
    builder.add(
      line,
      line,
      Decoration.widget({ widget: new ImagesWidget(images), block: true, side: 1 }),
    );
  }
  return builder.finish();
}

/** The images below their lines in live preview. Block widgets must come from a state field. */
export const inlineImages = StateField.define<DecorationSet>({
  create: build,
  update: (value, transaction) =>
    transaction.docChanged ||
    transaction.effects.some((effect) => effect.is(setImageContext)) ||
    syntaxTree(transaction.startState) !== syntaxTree(transaction.state)
      ? build(transaction.state)
      : value,
  provide: (field) => EditorView.decorations.from(field),
});
