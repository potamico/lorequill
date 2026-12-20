import type { EditorView } from "@codemirror/view";
import {
  insertHorizontalRule,
  insertTable,
  toggleBlock,
  toggleCodeBlock,
  toggleInline,
  type BlockFormat,
  type InlineFormat,
} from "../formatting";
import type { EditorLabelKey, EditorLabels, HostAction, TableCommand } from "../protocol";
import type { EditCommand } from "../table-commands";
import { inTable } from "../table-edit";
import { VIEW_MODES, type ViewMode } from "../view-mode";
import { TableMenu } from "./table-menu";
import type { ViewState } from "./view-modes";

/** What the toolbar's buttons do. */
export interface ToolbarActions {
  /** Applies an edit at the cursor. */
  format(command: EditCommand): void;
  runTableCommand(command: TableCommand): void;
  /** Asks the host for an action on the document. */
  request(action: HostAction): void;
  insertLink(): void;
  chooseMode(mode: ViewMode): void;
  toggleSource(): void;
}

interface ButtonSpec {
  readonly label: EditorLabelKey;
  readonly icon?: string;
  readonly text?: string;
  readonly run: () => void;
}

function makeButton(spec: ButtonSpec, texts: EditorLabels): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "lq-button";
  button.title = texts[spec.label];
  button.setAttribute("aria-label", texts[spec.label]);
  if (spec.icon) {
    const icon = document.createElement("span");
    icon.className = `codicon codicon-${spec.icon}`;
    icon.setAttribute("aria-hidden", "true");
    button.append(icon);
  } else {
    button.textContent = spec.text ?? "";
    button.classList.add("lq-text-button");
  }
  // Keep the editor selection: do not move focus on mouse down.
  button.addEventListener("mousedown", (event) => {
    event.preventDefault();
  });
  button.addEventListener("click", spec.run);
  return button;
}

/** A toolbar group; `name` is its accessible name, if it has one. */
function makeGroup(buttons: readonly HTMLButtonElement[], name?: string): HTMLElement {
  const group = document.createElement("div");
  group.className = "lq-group";
  if (name !== undefined) {
    group.setAttribute("aria-label", name);
  }
  group.append(...buttons);
  return group;
}

const MODE_LABELS: Readonly<Record<ViewMode, EditorLabelKey>> = {
  edit: "viewEdit",
  both: "viewBoth",
  view: "viewPreview",
};

/** The writing toolbar (§8): grouped buttons, icons from codicons, labels localized. */
export class Toolbar {
  private readonly modes = new Map<ViewMode, HTMLButtonElement>();
  private readonly source: HTMLButtonElement;
  /** Buttons that change the text; disabled while only the preview is visible. */
  private readonly editing: readonly HTMLButtonElement[];
  /** Check Pages, Commit, and Submit: shown only for a page of a folder with a ready profile. */
  private readonly managed: readonly HTMLButtonElement[];
  private readonly tableMenu: TableMenu;

  constructor(
    element: HTMLElement,
    private readonly view: EditorView,
    private readonly texts: EditorLabels,
    private readonly actions: ToolbarActions,
  ) {
    const table = this.button({
      label: "table",
      icon: "table",
      run: () => {
        this.useTableButton();
      },
    });
    this.tableMenu = new TableMenu(view, texts, table, (command) => {
      actions.runTableCommand(command);
    });
    const formatting = this.formattingGroups(table);
    this.editing = formatting.flat();
    this.source = this.button({
      label: "source",
      icon: "markdown",
      run: () => {
        actions.toggleSource();
      },
    });
    this.source.setAttribute("aria-pressed", "false");
    this.managed = [
      this.requestButton("checkPages", "checklist"),
      this.requestButton("commit", "git-commit"),
      this.requestButton("submit", "git-pull-request-create"),
    ];
    const spacer = document.createElement("div");
    spacer.className = "lq-spacer";

    element.setAttribute("role", "toolbar");
    element.setAttribute("aria-label", texts.toolbar);
    // Undo and redo stay available in `Preview`; the formatting groups need the visible editor.
    const history = [this.requestButton("undo", "discard"), this.requestButton("redo", "redo")];
    const groups = [history, ...formatting].map((buttons) => {
      const group = makeGroup(buttons);
      group.setAttribute("role", "group");
      return group;
    });
    element.replaceChildren(
      ...groups,
      spacer,
      this.modeControl(),
      makeGroup([this.source, this.requestButton("save", "save"), ...this.managed]),
    );
  }

  showMode({ chosen, effective, source }: ViewState): void {
    for (const [mode, button] of this.modes) {
      button.setAttribute("aria-pressed", String(mode === chosen));
    }
    for (const button of this.editing) {
      button.disabled = effective === "view";
    }
    this.source.disabled = effective === "view";
    this.source.setAttribute("aria-pressed", String(source));
  }

  showManaged(managed: boolean): void {
    for (const button of this.managed) {
      button.hidden = !managed;
    }
  }

  /** The cursor moved: the table button offers the table tools or a new table. */
  cursorMoved(): void {
    this.tableMenu.updateButton();
  }

  /** In a table, the button opens the table tools; elsewhere it inserts a table. */
  private useTableButton(): void {
    const { texts } = this;
    if (this.tableMenu.isOpen) {
      this.tableMenu.close();
      this.view.focus();
    } else if (inTable(this.view.state)) {
      this.tableMenu.open();
    } else {
      this.actions.format((state) => insertTable(state, [texts.tableHeader1, texts.tableHeader2]));
    }
  }

  private formattingGroups(table: HTMLButtonElement): readonly (readonly HTMLButtonElement[])[] {
    const inline = (label: InlineFormat & EditorLabelKey, icon: string): HTMLButtonElement =>
      this.formatButton({ label, icon }, (state) => toggleInline(state, label));
    const block = (
      label: BlockFormat & EditorLabelKey,
      look: { icon: string } | { text: string },
    ): HTMLButtonElement =>
      this.formatButton({ label, ...look }, (state) => toggleBlock(state, label));
    const link = this.button({
      label: "link",
      icon: "link",
      run: () => {
        this.actions.insertLink();
      },
    });
    return [
      [
        inline("bold", "bold"),
        inline("italic", "italic"),
        inline("strikethrough", "strikethrough"),
      ],
      [
        block("heading1", { text: "H1" }),
        block("heading2", { text: "H2" }),
        block("heading3", { text: "H3" }),
      ],
      [
        inline("code", "code"),
        this.formatButton({ label: "codeBlock", icon: "file-code" }, toggleCodeBlock),
        block("quote", { icon: "quote" }),
      ],
      [
        block("bullet", { icon: "list-unordered" }),
        block("numbered", { icon: "list-ordered" }),
        block("task", { icon: "tasklist" }),
      ],
      [
        link,
        table,
        this.formatButton(
          { label: "horizontalRule", icon: "horizontal-rule" },
          insertHorizontalRule,
        ),
      ],
    ];
  }

  /** Segmented view-mode control (§8). */
  private modeControl(): HTMLElement {
    for (const mode of VIEW_MODES) {
      const label = MODE_LABELS[mode];
      const button = this.button({
        label,
        text: this.texts[label],
        run: () => {
          this.actions.chooseMode(mode);
        },
      });
      this.modes.set(mode, button);
    }
    const group = makeGroup([...this.modes.values()], this.texts.viewModes);
    group.classList.add("lq-segmented");
    group.setAttribute("role", "group");
    return group;
  }

  private button(spec: ButtonSpec): HTMLButtonElement {
    return makeButton(spec, this.texts);
  }

  private formatButton(look: Omit<ButtonSpec, "run">, command: EditCommand): HTMLButtonElement {
    return this.button({
      ...look,
      run: () => {
        this.actions.format(command);
      },
    });
  }

  private requestButton(action: HostAction & EditorLabelKey, icon: string): HTMLButtonElement {
    return this.button({
      label: action,
      icon,
      run: () => {
        this.actions.request(action);
      },
    });
  }
}
