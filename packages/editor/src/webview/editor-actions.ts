import { openSearchPanel } from "@codemirror/search";
import type { EditorView } from "@codemirror/view";
import { insertImageLinks, insertPageLink } from "../formatting";
import {
  isLinkTarget,
  LIMITS,
  type HostAction,
  type ImageFile,
  type ImageLink,
  type TableCommand,
} from "../protocol";
import type { SyncClient } from "../sync-client";
import { TABLE_ACTIONS, type EditCommand } from "../table-commands";
import type { PreviewPane } from "./preview-pane";
import { focusTableCell } from "./table-grid-view";
import type { ViewModes } from "./view-modes";
import { post } from "./vscode-api";

/** What toolbar, links, and commands of the host do with the text. */
export class EditorActions {
  constructor(
    private readonly view: EditorView,
    private readonly client: SyncClient,
    private readonly modes: ViewModes,
    private readonly preview: PreviewPane,
  ) {}

  /** Applies an edit at the cursor. */
  format(command: EditCommand): void {
    const spec = command(this.view.state);
    if (spec) {
      this.view.dispatch(spec);
    }
    // In a table shown as a grid, the cell with the cursor gets the focus back (§8).
    if (!this.modes.livePreview || !focusTableCell(this.view)) {
      this.view.focus();
    }
  }

  runTableCommand(command: TableCommand): void {
    this.modes.ensureEditing();
    this.format(TABLE_ACTIONS[command]);
  }

  /** Asks the host for an action on the document. */
  request(action: HostAction): void {
    // Collected typing goes first, so the host acts on the complete text.
    this.client.flushNow();
    post({ type: "request", action });
  }

  /** Insert Link (§10): the host lets the author choose a page and answers with `insertLink`. */
  requestInsertLink(): void {
    const { from, to } = this.view.state.selection.main;
    this.client.flushNow();
    post({
      type: "insertLink",
      selection: this.view.state.sliceDoc(from, Math.min(to, from + LIMITS.maxLinkText)),
    });
  }

  /** The answer of the host to Insert Link. */
  insertChosenLink(text: string, destination: string): void {
    this.modes.ensureEditing();
    this.format((state) => insertPageLink(state, text, destination));
  }

  /** Pasted or dropped image files go to the host to be stored (#68). */
  sendImages(files: readonly ImageFile[], tooLarge: number): void {
    this.client.flushNow();
    post({ type: "insertImages", files, tooLarge });
  }

  /** Images dropped from VS Code's Explorer go to the host to be linked or copied (#68). */
  sendImageUris(uris: readonly string[]): void {
    this.client.flushNow();
    post({ type: "dropUris", uris });
  }

  /** The answer of the host to `insertImages` and `dropUris`. */
  insertImages(images: readonly ImageLink[]): void {
    this.modes.ensureEditing();
    this.format((state) => insertImageLinks(state, images));
  }

  /** Asks the host to open the target of a link (§8). */
  openLink(target: string): void {
    this.client.flushNow();
    post({ type: "openLink", target });
  }

  /** A link in the preview or in a table opens like a Ctrl+clicked link in the text (§8). */
  openRenderedLink(target: string): void {
    // The host validates the same way; an invalid target is not sent at all.
    if (!this.preview.showLocalTarget(target) && isLinkTarget(target)) {
      this.openLink(target);
    }
  }

  openSearch(replace: boolean): void {
    this.modes.ensureEditing();
    openSearchPanel(this.view);
    if (replace) {
      this.view.dom.querySelector<HTMLInputElement>(".cm-search input[name=replace]")?.focus();
    }
  }
}
