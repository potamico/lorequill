import type { EditorView } from "@codemirror/view";
import type { EditorLabels, TableCommand } from "../protocol";
import { TABLE_ACTIONS, TABLE_MENU } from "../table-commands";
import { inTable } from "../table-edit";
import { PopupMenu } from "./popup-menu";

/** The table button of the toolbar and the menu of the table tools below it. */
export class TableMenu {
  private readonly menu: PopupMenu;

  constructor(
    private readonly view: EditorView,
    private readonly texts: EditorLabels,
    private readonly button: HTMLButtonElement,
    private readonly run: (command: TableCommand) => void,
  ) {
    this.menu = new PopupMenu(view, button);
  }

  get isOpen(): boolean {
    return this.menu.isOpen;
  }

  /** The table button announces its menu while the cursor is in a table. */
  updateButton(): void {
    const active = inTable(this.view.state);
    const label = active ? this.texts.tableTools : this.texts.table;
    this.button.title = label;
    this.button.setAttribute("aria-label", label);
    this.button.setAttribute("aria-haspopup", active ? "menu" : "false");
  }

  close(): void {
    this.menu.close();
  }

  /** Opens the menu with the focus on its first tool; unavailable tools are disabled. */
  open(): void {
    const { view, texts } = this;
    this.menu.open(
      texts.tableTools,
      TABLE_MENU.map((group) =>
        group.map((command) => ({
          text: texts[command],
          disabled: TABLE_ACTIONS[command](view.state) === undefined,
          run: () => {
            this.run(command);
          },
        })),
      ),
    );
  }
}
