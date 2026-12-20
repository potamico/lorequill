import type { EditorView } from "@codemirror/view";
import {
  lineForTop,
  lineInBlock,
  offsetInBlock,
  topForLine,
  type BlockLines,
} from "../scroll-sync";
import type { PreviewPane } from "./preview-pane";

type Side = "editor" | "preview";

/** How long the scroll event that synchronization itself causes is ignored. */
const LOCK_MS = 100;

/** Keeps the scroll positions of editor and preview aligned in `Both` (§8, AT 56). */
export class ScrollCoupling {
  /** The side whose scroll position was just set by synchronization, to ignore its echo. */
  private lock: { side: Side; until: number } | undefined;
  private frame: number | undefined;

  constructor(
    private readonly view: EditorView,
    private readonly preview: PreviewPane,
    /** Whether both sides are visible. */
    private readonly active: () => boolean,
  ) {
    view.scrollDOM.addEventListener("scroll", () => {
      this.syncFrom("editor");
    });
    preview.element.addEventListener("scroll", () => {
      this.syncFrom("preview");
    });
  }

  /** Aligns the other side with `side`. */
  syncFrom(side: Side): void {
    if (!this.active()) {
      return;
    }
    if (this.lock?.side === side && performance.now() < this.lock.until) {
      return;
    }
    if (this.frame !== undefined) {
      cancelAnimationFrame(this.frame);
    }
    this.frame = requestAnimationFrame(() => {
      this.frame = undefined;
      if (side === "editor") {
        this.scrollPreviewToLine(this.editorTopLine());
      } else {
        const line = lineForTop(this.preview.anchors(), this.preview.element.scrollTop);
        this.lock = { side: "editor", until: performance.now() + LOCK_MS };
        this.scrollEditorToLine(line);
      }
    });
  }

  /** Shows `line` at the top of the preview, without moving the editor. */
  scrollPreviewToLine(line: number): void {
    const top = topForLine(this.preview.anchors(), line);
    this.lock = { side: "preview", until: performance.now() + LOCK_MS };
    this.preview.element.scrollTop = top;
  }

  /** The source lines of an editor block (see `BlockLines`). */
  private blockLines(block: { from: number; to: number }): BlockLines {
    const doc = this.view.state.doc;
    const first = doc.lineAt(block.from).number - 1;
    return { first, count: doc.lineAt(block.to).number - first };
  }

  /** The fractional source line (0-based) at the top of the editor's viewport. */
  private editorTopLine(): number {
    const { view } = this;
    const height = view.scrollDOM.getBoundingClientRect().top - view.documentTop;
    const block = view.lineBlockAtHeight(Math.max(0, height));
    return lineInBlock(
      this.blockLines(block),
      block.height > 0 ? (height - block.top) / block.height : 0,
    );
  }

  private scrollEditorToLine(line: number): void {
    const { view } = this;
    const doc = view.state.doc;
    const whole = Math.min(Math.max(Math.floor(line), 0), doc.lines - 1);
    const block = view.lineBlockAt(doc.line(whole + 1).from);
    const documentStart =
      view.documentTop - view.scrollDOM.getBoundingClientRect().top + view.scrollDOM.scrollTop;
    view.scrollDOM.scrollTop =
      documentStart + block.top + offsetInBlock(this.blockLines(block), line) * block.height;
  }
}
