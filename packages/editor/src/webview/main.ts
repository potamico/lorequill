import "@vscode/codicons/dist/codicon.css";
import "./main.css";
import { parseHostMessage, type EditorLabels } from "../protocol";
import { SyncClient } from "../sync-client";
import { EditorActions } from "./editor-actions";
import { handleHostMessage } from "./host-messages";
import { CompletionRequests } from "./link-completion-source";
import { livePreview } from "./live-preview";
import { PageEditor } from "./page-editor";
import { PreviewPane } from "./preview-pane";
import { ScrollCoupling } from "./scroll-coupling";
import { Toolbar } from "./toolbar";
import { ViewModes, type ViewState } from "./view-modes";
import { post } from "./vscode-api";

/**
 * The page editor's webview: creates its parts and connects them. Each part gets what it needs
 * from the others as parameters or callbacks:
 *
 * - `PageEditor`: the CodeMirror editor
 * - `PreviewPane` and `ScrollCoupling`: the rendered preview beside it
 * - `ViewModes`: `Edit`, `Both`, `Preview`, and `Source`
 * - `Toolbar`, and `EditorActions` for what its buttons and the host's commands do
 * - `handleHostMessage`: the messages of the extension
 */

// Typing is grouped so that one VS Code undo step covers a phrase (§7 undo semantics).
const client = new SyncClient(post, { groupingDelayMs: 600, maxGroupMs: 3000 });

/** Link completion asks the host; answers arrive as `completions` messages. */
const completions = new CompletionRequests((id, anchorsOf) => {
  post({ type: "complete", id, ...(anchorsOf === undefined ? {} : { anchorsOf }) });
});

// Labels and toolbar arrive with the first message of the host.
let labels: EditorLabels | undefined;
let toolbar: Toolbar | undefined;
/** Whether the page belongs to a folder with a ready profile. */
let managed = false;

const editorElement = document.getElementById("editor") ?? document.createElement("div");
editorElement.id = "editor";
const editor = new PageEditor(editorElement, completions, {
  edited: (changes, typing) => {
    client.local(changes, typing);
  },
  documentChanged: () => {
    preview.schedule();
  },
  cursorRested: (line, character) => {
    post({ type: "selection", line, character });
    toolbar?.cursorMoved();
  },
  blurred: () => {
    client.flushNow();
  },
  linkClicked: (target) => {
    actions.openLink(target);
  },
  imageInput: {
    images: (files, tooLarge) => {
      actions.sendImages(files, tooLarge);
    },
    uris: (uris) => {
      actions.sendImageUris(uris);
    },
  },
});

const preview = new PreviewPane({
  document: () => editor.view.state.doc,
  visible: () => modes.effective !== "edit",
  linkClicked: (target) => {
    actions.openRenderedLink(target);
  },
});

// The rendered preview of `Both` and `Preview` sits beside the editor (§8).
const workspace = document.createElement("div");
workspace.id = "workspace";
if (editorElement.isConnected) {
  editorElement.replaceWith(workspace);
} else {
  document.body.append(workspace);
}
workspace.append(editorElement, preview.element);

const modes = new ViewModes({ showLivePreview, showMode });
const scroll = new ScrollCoupling(editor.view, preview, () => modes.effective === "both");
const actions = new EditorActions(editor.view, client, modes, preview);

function showLivePreview(live: boolean): void {
  editor.setLivePreview(
    live
      ? livePreview(
          labels?.frontMatter ?? "Front Matter",
          () => {
            // The compact properties line reveals the Properties view (§8).
            post({ type: "request", action: "showProperties" });
          },
          (target) => {
            actions.openRenderedLink(target);
          },
        )
      : [],
  );
}

function showMode(state: ViewState): void {
  toolbar?.showMode(state);
  if (state.effective !== "edit") {
    preview.renderNow();
  }
  if (state.effective === "both") {
    preview.whenReady(() => {
      scroll.syncFrom("editor");
    });
  }
}

function labelsArrived(texts: EditorLabels): void {
  if (labels) {
    return;
  }
  labels = texts;
  preview.setLabels(texts.viewPreview, texts.previewApproximation);
  const element = document.getElementById("toolbar");
  if (element) {
    toolbar = new Toolbar(element, editor.view, texts, {
      format: (command) => {
        actions.format(command);
      },
      runTableCommand: (command) => {
        actions.runTableCommand(command);
      },
      request: (action) => {
        actions.request(action);
      },
      insertLink: () => {
        actions.requestInsertLink();
      },
      chooseMode: (mode) => {
        modes.choose(mode);
      },
      toggleSource: () => {
        modes.toggleSource();
      },
    });
    toolbar.showManaged(managed);
  }
}

new ResizeObserver(() => {
  preview.forgetAnchors();
  modes.resized();
}).observe(document.body);

window.addEventListener("message", (event: MessageEvent) => {
  const message = parseHostMessage(event.data);
  if (message) {
    handleHostMessage(message, {
      editor,
      client,
      preview,
      scroll,
      modes,
      actions,
      completions,
      labelsArrived,
      showManaged: (value) => {
        managed = value;
        toolbar?.showManaged(value);
      },
      openAdmonitionMenu: () => {
        toolbar?.openAdmonitionMenu();
      },
    });
  }
});

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") {
    client.flushNow();
  }
});

client.resync();
editor.view.focus();
