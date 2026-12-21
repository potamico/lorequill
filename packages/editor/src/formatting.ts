import {
  EditorSelection,
  type ChangeSpec,
  type EditorState,
  type Line,
  type TransactionSpec,
} from "@codemirror/state";

/**
 * Formatting commands of the writing toolbar (specification §8). Each returns a transaction, or
 * `undefined` when the selection is ambiguous and nothing is changed. Toggles are syntax-aware: a
 * second invocation removes formatting only when the selection is actually wrapped in it.
 */

export type InlineFormat = "bold" | "italic" | "strikethrough" | "code";
export type BlockFormat =
  "heading1" | "heading2" | "heading3" | "bullet" | "numbered" | "task" | "quote";

const INLINE_MARKERS: Readonly<Record<InlineFormat, string>> = {
  bold: "**",
  italic: "*",
  strikethrough: "~~",
  code: "`",
};

/** Length of the run of `character` ending at `position` (looking left). */
function runBefore(text: string, position: number, character: string): number {
  let length = 0;
  while (position - length - 1 >= 0 && text[position - length - 1] === character) {
    length++;
  }
  return length;
}

function runAfter(text: string, position: number, character: string): number {
  let length = 0;
  while (position + length < text.length && text[position + length] === character) {
    length++;
  }
  return length;
}

/**
 * Whether a run of marker characters contains the marker of `format`. For `*`: italic needs an odd
 * run (1 or 3), bold a run of 2 or 3, so `**bold**` is not italic and `*italic*` is not bold.
 */
function runContains(format: InlineFormat, run: number): boolean {
  switch (format) {
    case "bold":
      return run === 2 || run === 3;
    case "italic":
      return run === 1 || run === 3;
    case "strikethrough":
      return run === 2;
    case "code":
      return run === 1;
  }
}

/**
 * How many marker characters to remove when runs of `before` and `after` characters enclose the
 * text, or `undefined` if they are not the format's markers. Strikethrough has one or two tildes
 * on both sides (GFM); the others have their marker exactly.
 */
function enclosingMarker(format: InlineFormat, before: number, after: number): number | undefined {
  if (format === "strikethrough") {
    return before === after && (before === 1 || before === 2) ? before : undefined;
  }
  return runContains(format, before) && runContains(format, after)
    ? INLINE_MARKERS[format].length
    : undefined;
}

export function toggleInline(
  state: EditorState,
  format: InlineFormat,
): TransactionSpec | undefined {
  const marker = INLINE_MARKERS[format];
  const character = marker.charAt(0);
  const changes: ChangeSpec[] = [];
  const ranges = [];
  for (const range of state.selection.ranges) {
    const fromLine = state.doc.lineAt(range.from);
    const toLine = state.doc.lineAt(range.to);
    if (fromLine.number !== toLine.number) {
      // Inline formatting across lines is ambiguous; nothing is rewritten.
      return undefined;
    }
    const text = fromLine.text;
    const from = range.from - fromLine.from;
    const to = range.to - fromLine.from;
    const selected = text.slice(from, to);

    // Markers outside the selection: **|text|**
    const outsideBefore = runBefore(text, from, character);
    const outsideAfter = runAfter(text, to, character);
    const outside = enclosingMarker(format, outsideBefore, outsideAfter);
    if (outside !== undefined) {
      changes.push(
        { from: range.from - outside, to: range.from },
        { from: range.to, to: range.to + outside },
      );
      ranges.push(EditorSelection.range(range.from - outside, range.to - outside));
      continue;
    }
    // Markers inside the selection: |**text**|
    const insideBefore = runAfter(selected, 0, character);
    const insideAfter = runBefore(selected, selected.length, character);
    const inside = enclosingMarker(format, insideBefore, insideAfter);
    if (
      inside !== undefined &&
      selected.length >= inside * 2 &&
      outsideBefore === 0 &&
      outsideAfter === 0
    ) {
      changes.push(
        { from: range.from, to: range.from + inside },
        { from: range.to - inside, to: range.to },
      );
      ranges.push(EditorSelection.range(range.from, range.to - inside * 2));
      continue;
    }
    if (outsideBefore > 0 || outsideAfter > 0 || insideBefore > 0 || insideAfter > 0) {
      if (character === "*" || character === "~" || character === "`") {
        // Other markers of the same character touch the selection: adding more is ambiguous.
        return undefined;
      }
    }
    changes.push({ from: range.from, insert: marker }, { from: range.to, insert: marker });
    ranges.push(EditorSelection.range(range.from + marker.length, range.to + marker.length));
  }
  return {
    changes,
    selection: EditorSelection.create(ranges, state.selection.mainIndex),
    userEvent: "input.format",
  };
}

const HEADING = /^(#{1,6})[ \t]+/;
const BULLET = /^([ \t]*)[-*+][ \t]+(?!\[[ xX]\][ \t])/;
const TASK = /^([ \t]*)[-*+][ \t]+\[[ xX]\][ \t]+/;
const NUMBERED = /^([ \t]*)\d{1,9}[.)][ \t]+/;
const QUOTE = /^[ \t]{0,3}>[ \t]?/;

interface LineRange {
  readonly from: number;
  readonly text: string;
}

function selectedLines(state: EditorState): LineRange[] {
  const seen = new Set<number>();
  const lines: LineRange[] = [];
  for (const range of state.selection.ranges) {
    const first = state.doc.lineAt(range.from).number;
    // A selection that ends at the start of a line does not include that line.
    const endLine = state.doc.lineAt(range.to);
    const last =
      range.to > range.from && endLine.from === range.to ? endLine.number - 1 : endLine.number;
    for (let number = first; number <= Math.max(first, last); number++) {
      if (!seen.has(number)) {
        seen.add(number);
        const line = state.doc.line(number);
        lines.push({ from: line.from, text: line.text });
      }
    }
  }
  return lines.sort((a, b) => a.from - b.from);
}

/** Removes list and quote prefixes, keeping indentation. Returns the prefix length to remove. */
function listPrefix(text: string): { indent: string; length: number } | undefined {
  const match = TASK.exec(text) ?? BULLET.exec(text) ?? NUMBERED.exec(text);
  return match ? { indent: match[1] ?? "", length: match[0].length } : undefined;
}

export function toggleBlock(state: EditorState, format: BlockFormat): TransactionSpec | undefined {
  const lines = selectedLines(state);
  /** Replaces the `length` characters of the old prefix at `from` with `insert`. */
  const prefixes: { from: number; length: number; insert: string }[] = [];

  if (format === "heading1" || format === "heading2" || format === "heading3") {
    const level = Number(format.slice(-1));
    const all = lines.every((line) => HEADING.exec(line.text)?.[1]?.length === level);
    for (const line of lines) {
      const existing = HEADING.exec(line.text);
      const length = existing ? existing[0].length : 0;
      prefixes.push({ from: line.from, length, insert: all ? "" : `${"#".repeat(level)} ` });
    }
  } else if (format === "quote") {
    const blank = lines.every((line) => line.text.trim() === "");
    const all = !blank && lines.every((line) => QUOTE.test(line.text) || line.text.trim() === "");
    for (const line of lines) {
      const existing = QUOTE.exec(line.text);
      if (all) {
        if (existing) {
          prefixes.push({ from: line.from, length: existing[0].length, insert: "" });
        }
      } else if (!existing) {
        prefixes.push({ from: line.from, length: 0, insert: "> " });
      }
    }
  } else {
    const pattern = format === "bullet" ? BULLET : format === "task" ? TASK : NUMBERED;
    // Blank lines between items are skipped, but a blank line on its own starts a new item.
    const filled = lines.filter((line) => line.text.trim() !== "");
    const content = filled.length > 0 ? filled : lines;
    const all = filled.length > 0 && filled.every((line) => pattern.test(line.text));
    let number = 1;
    for (const line of content) {
      const existing = listPrefix(line.text);
      const indent = existing?.indent ?? /^[ \t]*/.exec(line.text)?.[0] ?? "";
      const length = existing?.length ?? indent.length;
      const marker =
        format === "bullet" ? "- " : format === "task" ? "- [ ] " : `${String(number++)}. `;
      prefixes.push({ from: line.from, length, insert: all ? indent : indent + marker });
    }
  }
  if (prefixes.length === 0) {
    return undefined;
  }
  const changes = state.changes(
    prefixes.map(({ from, length, insert }) => ({ from, to: from + length, insert })),
  );
  // A position at the line start or inside the old prefix lands behind the new one, so writing
  // can start right away (an empty line becomes `# |`, not `|# `).
  const map = (position: number): number => {
    const prefix = prefixes.find((p) => position >= p.from && position <= p.from + p.length);
    return prefix
      ? changes.mapPos(prefix.from, -1) + prefix.insert.length
      : changes.mapPos(position, 1);
  };
  const ranges = state.selection.ranges.map((range) =>
    EditorSelection.range(map(range.anchor), map(range.head)),
  );
  return {
    changes,
    selection: EditorSelection.create(ranges, state.selection.mainIndex),
    userEvent: "input.format",
  };
}

/** Wraps the selected lines in a fenced code block, or removes the fences around them. */
export function toggleCodeBlock(state: EditorState): TransactionSpec {
  const lines = selectedLines(state);
  const first = lines[0];
  const last = lines.at(-1);
  if (!first || !last) {
    return {};
  }
  const firstNumber = state.doc.lineAt(first.from).number;
  const lastNumber = state.doc.lineAt(last.from).number;
  if (firstNumber > 1 && lastNumber < state.doc.lines) {
    const before = state.doc.line(firstNumber - 1);
    const after = state.doc.line(lastNumber + 1);
    if (/^ {0,3}```/.test(before.text) && /^ {0,3}```[ \t]*$/.test(after.text)) {
      return {
        changes: [
          { from: before.from, to: Math.min(before.to + 1, state.doc.length) },
          { from: after.from - 1, to: after.to },
        ],
        userEvent: "input.format",
      };
    }
  }
  const lineBreak = state.lineBreak;
  return {
    changes: [
      { from: first.from, insert: `\`\`\`${lineBreak}` },
      { from: last.from + last.text.length, insert: `${lineBreak}\`\`\`` },
    ],
    // A cursor goes behind the opening fence, ready for the language; a selection stays.
    ...(state.selection.ranges.every((range) => range.empty)
      ? { selection: EditorSelection.cursor(first.from + 3) }
      : {}),
    userEvent: "input.format",
  };
}

/** Inserts a block on its own line at the cursor: a horizontal rule or a table template. */
/**
 * Where a block goes for a cursor on `line`, and the line breaks that keep it apart from the text
 * above: on an empty line, at that line; after text, below it. A block right below text would
 * join it, and `---` would turn it into a heading.
 */
function blockPlace(state: EditorState, line: Line): { at: number; before: string } {
  const lineBreak = state.lineBreak;
  if (line.text.trim() !== "") {
    return { at: line.to, before: lineBreak + lineBreak };
  }
  const above = line.number > 1 ? state.doc.line(line.number - 1).text : "";
  return { at: line.from, before: above.trim() === "" ? "" : lineBreak };
}

function insertBlock(state: EditorState, block: string): TransactionSpec {
  const range = state.selection.main;
  const line = state.doc.lineAt(range.head);
  const lineBreak = state.lineBreak;
  const { at, before } = blockPlace(state, line);
  const insert = `${before}${block}${lineBreak}`;
  return {
    changes: { from: at, insert },
    // Lengths in CodeMirror count every line break as one character, also for CRLF documents.
    selection: EditorSelection.cursor(at + state.toText(insert).length),
    userEvent: "input.format",
  };
}

export function insertHorizontalRule(state: EditorState): TransactionSpec {
  return insertBlock(state, "---");
}

/** Inserts a two-column table with the given header texts, aligned for readability. */
export function insertTable(
  state: EditorState,
  headers: readonly [string, string] = ["Column 1", "Column 2"],
): TransactionSpec {
  const widths = headers.map((header) => Math.max(3, header.length));
  const row = (cells: readonly string[]): string =>
    `| ${cells.map((cell, index) => cell.padEnd(widths[index] ?? 3)).join(" | ")} |`;
  return insertBlock(
    state,
    [row(headers), row(widths.map((width) => "-".repeat(width))), row(["", ""])].join(
      state.lineBreak,
    ),
  );
}

/**
 * Replaces the selection with image links (#68). One image gets its alt text selected, so the
 * author can describe it by typing; several go on lines of their own, with the cursor after them.
 * `alt` and `destination` come escaped and encoded from the host.
 */
export function insertImageLinks(
  state: EditorState,
  images: readonly { readonly alt: string; readonly destination: string }[],
): TransactionSpec | undefined {
  const [first] = images;
  if (!first) {
    return undefined;
  }
  const range = state.selection.main;
  const separator = state.lineBreak + state.lineBreak;
  const insert = images.map(({ alt, destination }) => `![${alt}](${destination})`).join(separator);
  const selection =
    images.length === 1
      ? EditorSelection.range(range.from + 2, range.from + 2 + first.alt.length)
      : EditorSelection.cursor(range.from + state.toText(insert).length);
  return {
    changes: { from: range.from, to: range.to, insert },
    selection,
    userEvent: "input.paste",
  };
}

/** The admonition types that Insert Admonition offers, in the order of its menu. */
export const ADMONITION_TYPES = ["note", "tip", "info", "warning", "danger", "example"] as const;
export type AdmonitionType = (typeof ADMONITION_TYPES)[number];

/** The indentation of a container's body in Material for MkDocs. */
const BODY_INDENT = "    ";

/**
 * Inserts a Material for MkDocs container. With a selection, its lines become the body of the
 * first part, indented below `header`; without one, `placeholder` is the body and is selected.
 * `rest` follows the first part, for the further tabs of a tab group. Blank lines keep the
 * container apart from the text around it.
 */
function insertContainer(
  state: EditorState,
  header: string,
  placeholder: string,
  { gap, rest = [] }: { readonly gap: boolean; readonly rest?: readonly string[] },
): TransactionSpec {
  const lineBreak = state.lineBreak;
  const range = state.selection.main;
  const headerLines = gap ? [header, ""] : [header];
  const blank = (number: number): boolean =>
    number < 1 || number > state.doc.lines || state.doc.line(number).text.trim() === "";
  if (range.empty) {
    const { at, before } = blockPlace(state, state.doc.lineAt(range.head));
    const start = `${before}${[...headerLines, BODY_INDENT].join(lineBreak)}`;
    const tail = rest.map((restLine) => `${lineBreak}${restLine}`).join("");
    const insert = `${start}${placeholder}${tail}${lineBreak}`;
    const from = at + state.toText(start).length;
    return {
      changes: { from: at, insert },
      selection: EditorSelection.range(from, from + placeholder.length),
      userEvent: "input.format",
    };
  }
  const first = state.doc.lineAt(range.from);
  let last = state.doc.lineAt(range.to);
  // A selection that ends at the start of a line does not take that line.
  if (range.to === last.from && last.number > first.number) {
    last = state.doc.line(last.number - 1);
  }
  // Selected lines that are indented, as in a list item, keep their place.
  const base = /^\s*/.exec(first.text)?.[0] ?? "";
  const body: string[] = [];
  for (let number = first.number; number <= last.number; number++) {
    const text = state.doc.line(number).text;
    body.push(
      text.trim() === ""
        ? ""
        : `${base}${BODY_INDENT}${text.startsWith(base) ? text.slice(base.length) : text.trimStart()}`,
    );
  }
  const lines = [
    ...(blank(first.number - 1) ? [] : [""]),
    ...headerLines.map((line) => (line === "" ? "" : `${base}${line}`)),
    ...body,
    ...rest.map((line) => (line === "" ? "" : `${base}${line}`)),
    ...(blank(last.number + 1) ? [] : [""]),
  ];
  const insert = lines.join(lineBreak);
  return {
    changes: { from: first.from, to: last.to, insert },
    selection: EditorSelection.cursor(first.from + state.toText(insert).length),
    userEvent: "input.format",
  };
}

/**
 * Inserts an admonition such as `!!! note`, or a collapsible block (`??? note`), around the
 * selected lines; without a selection, with `placeholder` selected as its text.
 */
export function insertAdmonition(
  state: EditorState,
  type: AdmonitionType,
  {
    collapsible = false,
    placeholder = "Text",
  }: { collapsible?: boolean; placeholder?: string } = {},
): TransactionSpec {
  return insertContainer(state, `${collapsible ? "???" : "!!!"} ${type}`, placeholder, {
    gap: false,
  });
}

/**
 * Inserts a group of two content tabs (`=== "Tab 1"`); the selected lines become the content of
 * the first tab. Labels are quoted, so a double quote in one is replaced by a single quote.
 */
export function insertContentTabs(
  state: EditorState,
  labels: readonly [string, string] = ["Tab 1", "Tab 2"],
  placeholder = "Text",
): TransactionSpec {
  const [first, second] = labels.map((label) => `=== "${label.replace(/"/g, "'")}"`);
  return insertContainer(state, first ?? "", placeholder, {
    gap: true,
    rest: ["", second ?? "", "", `${BODY_INDENT}${placeholder}`],
  });
}

/**
 * Inserts a link with the selection as its text and selects the destination placeholder. The
 * Insert Link dialog with page search is the extension's `lorequill.insertLink` command.
 */
export function insertLink(state: EditorState, destination = "page.md"): TransactionSpec {
  const range = state.selection.main;
  const text = state.sliceDoc(range.from, range.to) || "Link";
  const insert = `[${text}](${destination})`;
  const destinationStart = range.from + text.length + 3;
  return {
    changes: { from: range.from, to: range.to, insert },
    selection: EditorSelection.range(destinationStart, destinationStart + destination.length),
    userEvent: "input.format",
  };
}

/**
 * Replaces the selection with a link to a page chosen by Insert Link (§10). `text` is the display
 * text the author confirmed; brackets and backslashes in it are escaped so it stays one link. The
 * cursor ends after the link.
 */
export function insertPageLink(
  state: EditorState,
  text: string,
  destination: string,
): TransactionSpec {
  const range = state.selection.main;
  const label = text
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[\\[\]]/g, (character) => `\\${character}`);
  const insert = `[${label}](${destination})`;
  return {
    changes: { from: range.from, to: range.to, insert },
    selection: EditorSelection.cursor(range.from + insert.length),
    userEvent: "input.format",
  };
}

/**
 * Toggles the task-list checkbox whose marker (`[ ]`, `[x]`, or `[X]`) starts at `from`: a single
 * character changes, so the toggle is one small undoable edit (§8). `undefined` if there is no
 * marker at `from`.
 */
export function toggleTask(state: EditorState, from: number): TransactionSpec | undefined {
  const marker = state.sliceDoc(from, from + 3);
  if (!/^\[[ xX]\]$/.test(marker)) {
    return undefined;
  }
  return {
    changes: { from: from + 1, to: from + 2, insert: marker[1] === " " ? "x" : " " },
    userEvent: "input.toggle",
  };
}
