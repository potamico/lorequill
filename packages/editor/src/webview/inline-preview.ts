import { syntaxTree } from "@codemirror/language";
import type { EditorState, Range } from "@codemirror/state";
import {
  Decoration,
  type DecorationSet,
  type EditorView,
  ViewPlugin,
  type ViewUpdate,
  type WidgetType,
} from "@codemirror/view";
import type { SyntaxNode } from "@lezer/common";
import { readAdmonitionHeader } from "../admonition-syntax";
import { readTabTitle } from "../content-tab-syntax";
import { imageSource } from "../image-source";
import {
  AdmonitionTitleWidget,
  BulletWidget,
  CheckboxWidget,
  HorizontalRuleWidget,
  TabTitleWidget,
} from "./live-preview-widgets";
import { imageContext } from "./inline-images";
import { selects } from "./selection";

/**
 * The decorations of live preview inside the text (specification §8): Markdown syntax of headings,
 * emphasis, strikethrough, inline code, and links is hidden unless the cursor or selection is on
 * it; bullet markers are shown as bullets; quote markers, horizontal rules, and code fences are
 * hidden outside the cursor; headings, lists, quotes, and code blocks get line classes for the
 * reading layout.
 */

function touches(state: EditorState, from: number, to: number): boolean {
  return state.selection.ranges.some((range) => range.from <= to && range.to >= from);
}

function onCursorLine(state: EditorState, from: number, to: number): boolean {
  const first = state.doc.lineAt(from).number;
  const last = state.doc.lineAt(to).number;
  return state.selection.ranges.some((range) => {
    const line = state.doc.lineAt(range.head).number;
    return line >= first && line <= last;
  });
}

/** The indentation of a list (`.cm-lq-list` in `main.css`) and the width of a space, in `em`. */
const LIST_INDENT_EM = 1.2;
const SPACE_EM = 0.3;

const hidden = Decoration.replace({});
const bullet = Decoration.replace({ widget: new BulletWidget() });
const horizontalRule = Decoration.replace({ widget: new HorizontalRuleWidget() });
const inlineCode = Decoration.mark({ class: "cm-lq-inline-code" });
const imageSourceMark = Decoration.mark({ class: "cm-lq-image-source" });
/** Quote lines by nesting depth; quotes nested deeper look like the last one. */
const quoteLines = [1, 2, 3, 4, 5, 6].map((depth) =>
  Decoration.line({ class: depth === 1 ? "cm-lq-quote" : `cm-lq-quote-${String(depth)}` }),
);
const listLine = Decoration.line({ class: "cm-lq-list" });
const blankLine = Decoration.line({ class: "cm-lq-blank" });
const codeInfo = Decoration.mark({ class: "cm-lq-code-info" });
const fenceEnd = Decoration.line({ class: "cm-lq-fence-end" });
const checkboxes = [false, true].map((checked) =>
  Decoration.replace({ widget: new CheckboxWidget(checked) }),
);

const CONTAINERS = new Set(["Blockquote", "Admonition", "ContentTab"]);

function insideContainer(node: SyntaxNode): boolean {
  for (let parent = node.parent; parent; parent = parent.parent) {
    if (CONTAINERS.has(parent.name)) {
      return true;
    }
  }
  return false;
}

/**
 * Whether a block belongs to a list item directly: not through a quote, an admonition, or a tab,
 * which have their own indentation.
 */
function inListItem(node: SyntaxNode): boolean {
  for (let parent = node.parent; parent; parent = parent.parent) {
    if (CONTAINERS.has(parent.name)) {
      return false;
    }
    if (parent.name === "ListItem") {
      return true;
    }
  }
  return false;
}

/** How a container looks: the classes of its lines and the widget that replaces its marker. */
interface ContainerLook {
  readonly name: string;
  readonly classes: readonly string[];
  readonly title: WidgetType;
}

function containerLook(
  state: EditorState,
  node: SyntaxNode,
  marker: string,
): ContainerLook | undefined {
  if (node.name === "ContentTab") {
    const title = readTabTitle(marker);
    // Inside another box, a tab has only its label: a line shows the side bar of one box.
    const classes = insideContainer(node) ? [] : ["cm-lq-tab"];
    return title === undefined
      ? undefined
      : { name: "cm-lq-tab", classes, title: new TabTitleWidget(title) };
  }
  const header = readAdmonitionHeader(marker);
  return (
    header && {
      name: "cm-lq-adm",
      classes: ["cm-lq-adm", `cm-lq-adm-${header.family}`],
      title: new AdmonitionTitleWidget(header),
    }
  );
}

/**
 * Decorates an admonition or a content tab: classes for its lines (up to the last line with
 * content), the marker replaced by the title outside the cursor line, and the body indentation
 * hidden. In a list item, the block is indented like the item's text instead of by spaces.
 */
function decorateContainer(
  state: EditorState,
  decorations: Range<Decoration>[],
  node: SyntaxNode,
  mark: SyntaxNode,
): void {
  const { from, to } = node;
  const { from: markFrom, to: markTo } = mark;
  const look = containerLook(state, node, state.sliceDoc(markFrom, markTo));
  if (!look) {
    return;
  }
  const first = state.doc.lineAt(from);
  let last = state.doc.lineAt(to);
  while (last.number > first.number && last.text.trim() === "") {
    last = state.doc.line(last.number - 1);
  }
  const markerIndent = markFrom - first.from;
  const listIndent =
    markerIndent > 0 && state.sliceDoc(first.from, markFrom).trim() === "" && inListItem(node);
  // The list's own indentation, and the width of the spaces before the marker.
  const indentation = `--lq-indent: ${String(LIST_INDENT_EM + markerIndent * SPACE_EM)}em`;
  for (let number = first.number; number <= last.number; number++) {
    const line = state.doc.line(number);
    const classes = [...look.classes];
    if (listIndent) {
      classes.push(`${look.name}-in-list`);
    }
    if (number === first.number) {
      classes.push(`${look.name}-title`);
    }
    if (number === last.number) {
      classes.push(`${look.name}-last`);
    }
    decorations.push(
      Decoration.line({
        class: classes.join(" "),
        ...(listIndent ? { attributes: { style: indentation } } : {}),
      }).range(line.from),
    );
    if (!onCursorLine(state, line.from, line.to)) {
      const indentFrom = listIndent ? line.from : line.from + markerIndent;
      const indentTo = line.from + markerIndent + (number === first.number ? 0 : 4);
      if (
        indentFrom < indentTo &&
        indentTo <= line.to &&
        state.sliceDoc(indentFrom, indentTo).trim() === ""
      ) {
        decorations.push(hidden.range(indentFrom, indentTo));
      }
    }
  }
  if (!onCursorLine(state, markFrom, markTo)) {
    decorations.push(Decoration.replace({ widget: look.title }).range(markFrom, markTo));
  }
}

const headingLines = [1, 2, 3, 4, 5, 6].map((level) =>
  Decoration.line({ class: `cm-lq-heading cm-lq-h${String(level)}` }),
);

/** Adds a line decoration to every line from `from` to `to`. */
function decorateLines(
  state: EditorState,
  decorations: Range<Decoration>[],
  from: number,
  to: number,
  decoration: (index: number, count: number) => Decoration,
): void {
  const first = state.doc.lineAt(from).number;
  const last = state.doc.lineAt(to).number;
  for (let line = first; line <= last; line++) {
    decorations.push(decoration(line - first, last - first + 1).range(state.doc.line(line).from));
  }
}

const codeLines = new Map<string, Decoration>();
/** A line of a fenced code block; the first and last line get rounded corners. */
function codeLine(index: number, count: number): Decoration {
  const classes = ["cm-lq-code-block"];
  if (index === 0) {
    classes.push("cm-lq-code-first");
  }
  if (index === count - 1) {
    classes.push("cm-lq-code-last");
  }
  const key = classes.join(" ");
  let decoration = codeLines.get(key);
  if (!decoration) {
    decoration = Decoration.line({ class: key });
    codeLines.set(key, decoration);
  }
  return decoration;
}

function quotesAround(node: SyntaxNode): number {
  let count = 0;
  for (let parent = node.parent; parent; parent = parent.parent) {
    if (parent.name === "Blockquote") {
      count++;
    }
  }
  return count;
}

const INLINE_CONTAINERS = new Set([
  "Emphasis",
  "StrongEmphasis",
  "Strikethrough",
  "InlineCode",
  "Link",
]);
const INLINE_MARKS = new Set([
  "EmphasisMark",
  "StrikethroughMark",
  "CodeMark",
  "LinkMark",
  "URL",
  "LinkTitle",
]);

function buildInline(view: EditorView): DecorationSet {
  const { state } = view;
  const decorations: Range<Decoration>[] = [];
  const codeBlocks: { from: number; to: number }[] = [];
  // Blocks that span two visible ranges are entered twice but decorated once.
  const containers = new Set<number>();
  for (const { from, to } of view.visibleRanges) {
    syntaxTree(state).iterate({
      from,
      to,
      enter: (node) => {
        const name = node.name;
        const heading = /^(?:ATXHeading([1-6])|SetextHeading([12]))$/.exec(name);
        if (heading) {
          const level = Number(heading[1] ?? heading[2]);
          const line = headingLines[level - 1];
          if (line) {
            decorations.push(line.range(state.doc.lineAt(node.from).from));
          }
        }
        if (name === "Table" && !selects(state, node.from, node.to)) {
          // Shown as a grid by `tableGrid`.
          return false;
        }
        if (name === "FencedCode") {
          codeBlocks.push({ from: node.from, to: node.to });
          decorateLines(state, decorations, node.from, node.to, codeLine);
          if (!touches(state, node.from, node.to)) {
            // Hide the fences; the language stays visible as a small label.
            const cursor = node.node.cursor();
            if (cursor.firstChild()) {
              do {
                if (cursor.name === "CodeMark") {
                  decorations.push(hidden.range(cursor.from, cursor.to));
                  const line = state.doc.lineAt(cursor.from);
                  if (
                    line.from > node.from &&
                    line.text.trim() === state.sliceDoc(cursor.from, cursor.to)
                  ) {
                    // The closing fence line keeps only a little space below the code.
                    decorations.push(fenceEnd.range(line.from));
                  }
                } else if (cursor.name === "CodeInfo") {
                  decorations.push(codeInfo.range(cursor.from, cursor.to));
                }
              } while (cursor.nextSibling());
            }
          }
          return false;
        }
        if (
          (name === "BulletList" || name === "OrderedList") &&
          !node.node.parent?.parent?.name.endsWith("List")
        ) {
          // Top-level lists are indented; nested lists keep the indentation of their source.
          decorateLines(state, decorations, node.from, node.to, () => listLine);
          return undefined;
        }
        if (name === "Blockquote") {
          // The lines of a nested quote also have the classes of the quotes around it.
          const quoteLine = quoteLines[quotesAround(node.node)];
          if (quoteLine) {
            decorateLines(state, decorations, node.from, node.to, () => quoteLine);
          }
          return undefined;
        }
        if (name === "Admonition" || name === "ContentTab") {
          const mark = node.node.getChild(`${name}Mark`);
          if (mark && !containers.has(node.from)) {
            containers.add(node.from);
            decorateContainer(state, decorations, node.node, mark);
          }
          return undefined;
        }
        if (name === "TaskMarker") {
          if (!onCursorLine(state, node.from, node.to)) {
            const checked = /[xX]/.test(state.sliceDoc(node.from + 1, node.from + 2));
            const checkbox = checkboxes[checked ? 1 : 0];
            if (checkbox) {
              decorations.push(checkbox.range(node.from, node.to));
            }
          }
          return undefined;
        }
        if (name === "QuoteMark") {
          if (!onCursorLine(state, node.from, node.to)) {
            // Hide "> " including one space after the marker.
            const after = state.sliceDoc(node.to, node.to + 1) === " " ? node.to + 1 : node.to;
            decorations.push(hidden.range(node.from, after));
          }
          return undefined;
        }
        if (name === "HorizontalRule") {
          if (!onCursorLine(state, node.from, node.to)) {
            decorations.push(horizontalRule.range(node.from, node.to));
          }
          return undefined;
        }
        if (name === "InlineCode") {
          decorations.push(inlineCode.range(node.from, node.to));
        }
        if (/^ATXHeading[1-6]$/.test(name)) {
          if (!onCursorLine(state, node.from, node.to)) {
            const mark = node.node.getChild("HeaderMark");
            if (mark) {
              // Hide "# " including the space after the marker.
              const end = Math.min(mark.to + 1, node.to);
              decorations.push(hidden.range(mark.from, end));
            }
          }
          return;
        }
        if (name === "Image") {
          // An image shown below its line (`inline-images.ts`) keeps its Markdown, muted.
          const url = node.node.getChild("URL");
          const context = state.field(imageContext, false) ?? {};
          if (
            url &&
            !touches(state, node.from, node.to) &&
            imageSource(context, state.sliceDoc(url.from, url.to)) !== undefined
          ) {
            decorations.push(imageSourceMark.range(node.from, node.to));
          }
          return false;
        }
        if (INLINE_CONTAINERS.has(name)) {
          if (touches(state, node.from, node.to)) {
            return false;
          }
          const cursor = node.node.cursor();
          if (cursor.firstChild()) {
            do {
              if (INLINE_MARKS.has(cursor.name) && cursor.to > cursor.from) {
                decorations.push(hidden.range(cursor.from, cursor.to));
              }
            } while (cursor.nextSibling());
          }
          return name === "Link" ? false : undefined;
        }
        if (name === "ListMark") {
          const text = state.sliceDoc(node.from, node.to);
          if (node.node.parent?.getChild("Task") && !onCursorLine(state, node.from, node.to)) {
            // A task item shows its checkbox instead of a bullet or number.
            const after = state.sliceDoc(node.to, node.to + 1) === " " ? node.to + 1 : node.to;
            decorations.push(hidden.range(node.from, after));
            return undefined;
          }
          if (
            (text === "-" || text === "*" || text === "+") &&
            !onCursorLine(state, node.from, node.to)
          ) {
            decorations.push(bullet.range(node.from, node.to));
          }
        }
        return undefined;
      },
    });
    // Blank lines between blocks are lower, so paragraphs read like rendered Markdown.
    for (let position = from; position <= to;) {
      const line = state.doc.lineAt(position);
      if (
        line.length === 0 &&
        !codeBlocks.some((block) => block.from <= line.from && block.to >= line.from)
      ) {
        decorations.push(blankLine.range(line.from));
      }
      position = line.to + 1;
    }
  }
  return Decoration.set(decorations, true);
}

/** Decorates the visible part of the text, again after every change of text, cursor, or view. */
export const inlinePreview = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = buildInline(view);
    }
    update(update: ViewUpdate): void {
      if (
        update.docChanged ||
        update.selectionSet ||
        update.viewportChanged ||
        syntaxTree(update.startState) !== syntaxTree(update.state) ||
        update.startState.field(imageContext, false) !== update.state.field(imageContext, false)
      ) {
        this.decorations = buildInline(update.view);
      }
    }
  },
  { decorations: (plugin) => plugin.decorations },
);
