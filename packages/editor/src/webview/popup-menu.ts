import type { EditorView } from "@codemirror/view";

/** An entry of a popup menu. */
export interface MenuItem {
  readonly text: string;
  readonly disabled?: boolean;
  readonly run: () => void;
}

/**
 * The menu of a toolbar button, below it: the arrow keys, Home, and End move between the
 * available items, Escape and Tab close it and return to the text, and a click outside closes it.
 */
export class PopupMenu {
  private menu: HTMLElement | undefined;

  constructor(
    private readonly view: EditorView,
    private readonly button: HTMLButtonElement,
  ) {}

  get isOpen(): boolean {
    return this.menu !== undefined;
  }

  close(): void {
    this.menu?.remove();
    this.menu = undefined;
    this.button.setAttribute("aria-expanded", "false");
    document.removeEventListener("mousedown", this.closeOnOutsideClick, true);
  }

  /** Opens the menu with the focus on its first available item; groups are separated. */
  open(label: string, groups: readonly (readonly MenuItem[])[]): void {
    const { view, button: anchor } = this;
    this.close();
    const menu = document.createElement("div");
    menu.className = "lq-menu";
    menu.setAttribute("role", "menu");
    menu.setAttribute("aria-label", label);
    const items: HTMLButtonElement[] = [];
    groups.forEach((group, index) => {
      if (index > 0) {
        const separator = document.createElement("div");
        separator.className = "lq-menu-separator";
        separator.setAttribute("role", "separator");
        menu.append(separator);
      }
      for (const entry of group) {
        const item = document.createElement("button");
        item.type = "button";
        item.className = "lq-menu-item";
        item.setAttribute("role", "menuitem");
        item.tabIndex = -1;
        item.textContent = entry.text;
        item.disabled = entry.disabled ?? false;
        item.addEventListener("mousedown", (event) => {
          event.preventDefault();
        });
        item.addEventListener("click", () => {
          this.close();
          entry.run();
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
    // A click on the button toggles the menu itself.
    if (!this.menu?.contains(target) && !this.button.contains(target)) {
      this.close();
    }
  };
}
