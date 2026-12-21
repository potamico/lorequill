import { defaultKeymap, indentLess, indentMore } from "@codemirror/commands";
import { search, searchKeymap } from "@codemirror/search";
import {
  Annotation,
  type ChangeSet,
  Compartment,
  EditorState,
  type Extension,
  Prec,
} from "@codemirror/state";
import { drawSelection, EditorView, highlightActiveLine, keymap } from "@codemirror/view";
import { editorMarkdown } from "../editor-markdown";
import { linkTargetAt } from "../link-at";
import type { EditorSettings } from "../protocol";
import type { ViewInstruction } from "../sync-client";
import type { EditCommand } from "../table-commands";
import { nextCell, previousCell, tableEnter } from "../table-edit";
import { editorTheme, highlighting, settingsExtension } from "./editor-theme";
import { type CompletionRequests, linkCompletion } from "./link-completion-source";
import type { ImageContext } from "../image-source";
import { imageInput, type ImageInputEvents } from "./image-input";
import { imageContext, setImageContext } from "./inline-images";
import { autoPair } from "./smart-input";

/** Marks transactions that come from the host, so they are not sent back (no echo loop). */
const fromHost = Annotation.define<boolean>();

/** What the editor reports to the rest of the webview. */
export interface PageEditorEvents {
  /** The author changed the text; `typing` for changes that continue a phrase. */
  edited(changes: ChangeSet, typing: boolean): void;
  /** The text changed, by the author or by the host. */
  documentChanged(): void;
  /** The cursor rests at a 0-based position, after a short pause. */
  cursorRested(line: number, character: number): void;
  blurred(): void;
  /** Ctrl+click (Cmd+click on macOS) on a link. */
  linkClicked(target: string): void;
  /** Images were pasted or dropped (#68). */
  readonly imageInput: ImageInputEvents;
}

/** The CodeMirror editor of the page: its extensions and the parts that change at runtime. */
export class PageEditor {
  readonly view: EditorView;
  private readonly settings = new Compartment();
  private readonly preview = new Compartment();

  constructor(parent: HTMLElement, completions: CompletionRequests, events: PageEditorEvents) {
    const nonce =
      document.querySelector<HTMLMetaElement>('meta[name="lorequill-nonce"]')?.content ?? "";
    this.view = new EditorView({
      parent,
      state: EditorState.create({
        doc: "",
        extensions: [
          EditorView.cspNonce.of(nonce),
          // No CodeMirror history: undo and redo belong to the VS Code document (§7). The Markdown
          // keymap continues lists and quotes on Enter and ends them on an empty item (§8).
          editorMarkdown(),
          // In a table, Tab and Shift+Tab move between cells and Enter adds a row (§8). Outside a
          // table these commands decline, so Tab indents lists and Enter continues them.
          Prec.high(
            keymap.of([
              { key: "Tab", run: tableKey(nextCell), shift: tableKey(previousCell) },
              { key: "Enter", run: tableKey(tableEnter) },
            ]),
          ),
          keymap.of([
            ...searchKeymap,
            { key: "Tab", run: indentMore, shift: indentLess },
            ...defaultKeymap,
          ]),
          autoPair,
          linkCompletion(completions),
          drawSelection(),
          highlightActiveLine(),
          highlighting,
          search({ top: true }),
          editorTheme,
          this.settings.of([]),
          this.preview.of([]),
          EditorView.contentAttributes.of({ "aria-label": "Markdown" }),
          imageContext,
          followLinks(events),
          imageInput(events.imageInput),
          reportUpdates(events),
        ],
      }),
    });
  }

  applySettings(settings: EditorSettings): void {
    this.view.dispatch({ effects: this.settings.reconfigure(settingsExtension(settings)) });
  }

  /** Tells the editor where the page lies, for the images shown in `Edit`. */
  setImageContext(context: ImageContext): void {
    this.view.dispatch({ effects: setImageContext.of(context) });
  }

  /** Configures the live-preview decorations; `[]` shows the plain source. */
  setLivePreview(extension: Extension): void {
    this.view.dispatch({ effects: this.preview.reconfigure(extension) });
  }

  /** Follows the host's document, as the sync client instructs. */
  follow(instruction: ViewInstruction): void {
    if (instruction.kind === "apply") {
      this.view.dispatch({ changes: instruction.changes, annotations: fromHost.of(true) });
    } else if (instruction.kind === "reset") {
      this.view.dispatch({
        changes: { from: 0, to: this.view.state.doc.length, insert: instruction.text },
        annotations: fromHost.of(true),
      });
    }
  }
}

/** A key binding for a table command: handled in a table, passed on outside one. */
function tableKey(command: EditCommand) {
  return (target: EditorView): boolean => {
    const spec = command(target.state);
    if (!spec) {
      return false;
    }
    target.dispatch(spec);
    return true;
  };
}

/** Ctrl+click on a link opens it; links are underlined while Ctrl is held (§8). */
function followLinks(events: PageEditorEvents): Extension {
  const showLinks = (event: KeyboardEvent | MouseEvent, view: EditorView): boolean => {
    view.dom.classList.toggle("cm-lq-follow", event.ctrlKey || event.metaKey);
    return false;
  };
  return EditorView.domEventHandlers({
    mousedown(event, view) {
      if (event.button !== 0 || !(event.ctrlKey || event.metaKey)) {
        return false;
      }
      const position = view.posAtCoords({ x: event.clientX, y: event.clientY });
      const target = position === null ? undefined : linkTargetAt(view.state, position);
      if (!target) {
        return false;
      }
      event.preventDefault();
      events.linkClicked(target);
      return true;
    },
    keydown: showLinks,
    keyup: showLinks,
    mousemove: showLinks,
  });
}

function reportUpdates(events: PageEditorEvents): Extension {
  let selectionTimer: ReturnType<typeof setTimeout> | undefined;
  return EditorView.updateListener.of((update) => {
    for (const transaction of update.transactions) {
      if (transaction.docChanged && !transaction.annotation(fromHost)) {
        const typing = transaction.isUserEvent("input.type") || transaction.isUserEvent("delete");
        events.edited(transaction.changes, typing);
      }
    }
    if (update.docChanged) {
      events.documentChanged();
    }
    if (update.selectionSet || update.docChanged) {
      const { view } = update;
      clearTimeout(selectionTimer);
      selectionTimer = setTimeout(() => {
        const head = view.state.selection.main.head;
        const line = view.state.doc.lineAt(head);
        events.cursorRested(line.number - 1, head - line.from);
      }, 100);
    }
    if (update.focusChanged && !update.view.hasFocus) {
      events.blurred();
    }
  });
}
