import type { EditorView } from "@codemirror/view";
import type { EditorLabels, TableCommand } from "../protocol";
import { TABLE_ACTIONS, TABLE_MENU } from "../table-commands";
import { inTable } from "../table-edit";

/** The table button of the toolbar and the menu of the table tools below it. */
export class TableMenu {
  private menu: HTMLElement | undefined;

  constructor(
    private readonly view: EditorView,
    private readonly texts: EditorLabels,
    private readonly button: HTMLButtonElement,
    private readonly run: (command: TableCommand) => void,
  ) {}

  get isOpen(): boolean {
    return this.menu !== undefined;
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
    this.menu?.remove();
    this.menu = undefined;
    this.button.setAttribute("aria-expanded", "false");
    document.removeEventListener("mousedown", this.closeOnOutsideClick, true);
  }

  /** Opens the menu with the focus on its first tool; unavailable tools are disabled. */
  open(): void {
    const { view, texts, button: anchor } = this;
    this.close();
    const menu = document.createElement("div");
    menu.className = "lq-menu";
    menu.setAttribute("role", "menu");
    menu.setAttribute("aria-label", texts.tableTools);
    const items: HTMLButtonElement[] = [];
    TABLE_MENU.forEach((group, index) => {
      if (index > 0) {
        const separator = document.createElement("div");
        separator.className = "lq-menu-separator";
        separator.setAttribute("role", "separator");
        menu.append(separator);
      }
      for (const command of group) {
        const item = document.createElement("button");
        item.type = "button";
        item.className = "lq-menu-item";
        item.setAttribute("role", "menuitem");
        item.tabIndex = -1;
        item.textContent = texts[command];
        item.disabled = TABLE_ACTIONS[command](view.state) === undefined;
        item.addEventListener("mousedown", (event) => {
          event.preventDefault();
        });
        item.addEventListener("click", () => {
          this.close();
          this.run(command);
        });
        menu.append(item);
        if (!item.disabled) {
          items.push(item);
        }
      }
    });
    menu.addEventListener("keydown", (event) => {
      const current = items.indexOf(document.activeElement as HTMLButtonElement);
      const move = (index: number): void => {
        items[(index + items.length) % items.length]?.focus();
      };
      if (event.key === "ArrowDown") {
        move(current + 1);
      } else if (event.key === "ArrowUp") {
        move(current - 1);
      } else if (event.key === "Home") {
        move(0);
      } else if (event.key === "End") {
        move(items.length - 1);
      } else if (event.key === "Escape" || event.key === "Tab") {
        this.close();
        view.focus();
      } else {
        return;
      }
      event.preventDefault();
    });
    const rect = anchor.getBoundingClientRect();
    menu.style.left = `${String(Math.round(rect.left))}px`;
    menu.style.top = `${String(Math.round(rect.bottom + 2))}px`;
    document.body.append(menu);
    // Keep the menu inside the window when the button is near its right edge.
    const overflow = rect.left + menu.offsetWidth - (window.innerWidth - 4);
    if (overflow > 0) {
      menu.style.left = `${String(Math.max(4, Math.round(rect.left - overflow)))}px`;
    }
    this.menu = menu;
    anchor.setAttribute("aria-expanded", "true");
    document.addEventListener("mousedown", this.closeOnOutsideClick, true);
    items[0]?.focus();
  }

  private readonly closeOnOutsideClick = (event: MouseEvent): void => {
    const target = event.target instanceof Node ? event.target : null;
    // A click on the table button toggles the menu itself.
    if (!this.menu?.contains(target) && !this.button.contains(target)) {
      this.close();
    }
  };
}
