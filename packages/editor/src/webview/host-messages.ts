import { setDiagnostics } from "@codemirror/lint";
import { EditorView } from "@codemirror/view";
import { toLintDiagnostics } from "../diagnostics";
import type { EditorCommand, EditorLabels, HostMessage, PageLocation } from "../protocol";
import type { PreviewContext } from "../render";
import type { SyncClient } from "../sync-client";
import { isTableCommand } from "../table-commands";
import type { EditorActions } from "./editor-actions";
import type { CompletionRequests } from "./link-completion-source";
import type { PageEditor } from "./page-editor";
import type { PreviewPane } from "./preview-pane";
import type { ScrollCoupling } from "./scroll-coupling";
import type { ViewModes } from "./view-modes";
import { post } from "./vscode-api";

/** The parts of the webview that the host's messages act on. */
export interface HostMessageTargets {
  readonly editor: PageEditor;
  readonly client: SyncClient;
  readonly preview: PreviewPane;
  readonly scroll: ScrollCoupling;
  readonly modes: ViewModes;
  readonly actions: EditorActions;
  readonly completions: CompletionRequests;
  /** The labels have arrived; called before the document is shown. */
  labelsArrived(labels: EditorLabels): void;
  showManaged(managed: boolean): void;
  /** Opens the toolbar's menu of admonitions and content tabs. */
  openAdmonitionMenu(): void;
}

function previewContext(page: PageLocation | undefined): PreviewContext {
  return page ? { pagePath: page.path, resourceBase: page.resourceBase } : {};
}

/** Acts on a validated message of the host (see `HostMessage`). */
export function handleHostMessage(message: HostMessage, targets: HostMessageTargets): void {
  const { editor, client, preview, modes, actions } = targets;
  switch (message.type) {
    case "init":
      targets.labelsArrived(message.labels);
      preview.setContext(previewContext(message.page));
      editor.setImageContext(previewContext(message.page));
      editor.applySettings(message.settings);
      editor.follow(client.init(message.version, message.text));
      modes.restart();
      break;
    case "update":
      editor.follow(client.update(message.version, message.changes));
      break;
    case "ack":
      editor.follow(client.ack(message.id, message.version));
      break;
    case "reject":
      editor.follow(client.reject(message.id));
      break;
    case "settings":
      editor.applySettings(message.settings);
      break;
    case "diagnostics": {
      const { state } = editor.view;
      const diagnostics = toLintDiagnostics(state.doc, message.diagnostics);
      editor.view.dispatch(setDiagnostics(state, diagnostics));
      break;
    }
    case "insertLink":
      actions.insertChosenLink(message.text, message.destination);
      break;
    case "insertImages":
      actions.insertImages(message.images);
      break;
    case "completions":
      targets.completions.answer(message.id, message.items);
      break;
    case "context":
      targets.showManaged(message.managed);
      preview.setContext(previewContext(message.page));
      editor.setImageContext(previewContext(message.page));
      preview.schedule();
      break;
    case "command":
      runCommand(message.command, targets);
      break;
    case "reveal":
      reveal(message.line, targets);
      break;
    case "flush":
      client.flushNow();
      post({ type: "flushed", token: message.token });
      break;
  }
}

function runCommand(command: EditorCommand, targets: HostMessageTargets): void {
  const { actions, modes } = targets;
  if (isTableCommand(command)) {
    actions.runTableCommand(command);
    return;
  }
  switch (command) {
    case "insertLink":
      actions.requestInsertLink();
      break;
    case "insertAdmonition":
      targets.openAdmonitionMenu();
      break;
    case "viewEdit":
      modes.choose("edit");
      break;
    case "viewBoth":
      modes.choose("both");
      break;
    case "viewPreview":
      modes.choose("view");
      break;
    case "find":
    case "replace":
      actions.openSearch(command === "replace");
      break;
  }
}

/** Shows a line at the top of whatever is visible (outline navigation, links to headings). */
function reveal(hostLine: number, { editor, preview, scroll, modes }: HostMessageTargets): void {
  const { view } = editor;
  // The host counts lines in its document, which may lag behind unsent typing by a few
  // characters, so the line is clamped instead of trusted.
  const line = view.state.doc.line(Math.min(hostLine + 1, view.state.doc.lines));
  view.dispatch({
    selection: { anchor: line.from },
    effects: EditorView.scrollIntoView(line.from, { y: "start", yMargin: 16 }),
  });
  if (modes.effective !== "edit") {
    preview.whenReady(() => {
      scroll.scrollPreviewToLine(line.number - 1);
    });
  }
  if (modes.effective === "view") {
    preview.element.focus();
  } else {
    view.focus();
  }
}
