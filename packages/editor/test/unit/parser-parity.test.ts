import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { parserDifferences } from "./parser-constructs";

// The editor parses Markdown with Lezer, the checks and the preview with micromark (decision D39).
// A difference shows as an editor display that disagrees with the preview. micromark decides: fix
// the editor's side, or list the difference here with its reason.

/** Why a known difference is accepted. */
const REASONS = {
  references:
    "Lezer parses incrementally and does not know the definitions, so [text] without one is a link to it.",
  footnotes: "Lezer has no footnotes and sees [^1] as a reference link.",
  tabs: "The editor has no content tabs; their indented body is an indented code block to it.",
  lazyContinuation:
    "An unindented line after the body continues the paragraph, as in quotes (admonition-syntax.ts).",
  quotedAdmonition: "The container scan of the checks does not look inside quotes.",
  bareHost: "Lezer links bare addresses only with a dot in the host name.",
  longTildeRun: "Lezer pairs two tildes of a longer run; GFM allows one or two.",
  frontMatterFence:
    "Lezer reads the front matter as Markdown, so a code fence in a YAML text stays open after it.",
} as const;

interface KnownDifference {
  readonly reason: keyof typeof REASONS;
  readonly differences: readonly string[];
}

const SAMPLES = resolve(import.meta.dirname, "../../../../samples");

const pages = ["demo", "findings"].flatMap((sample) =>
  readdirSync(join(SAMPLES, sample, "docs"), { recursive: true, encoding: "utf8" })
    .filter((name) => name.endsWith(".md"))
    .map((name) => `${sample}/docs/${name.split(/[\\/]/).join("/")}`)
    .sort(),
);

const KNOWN_IN_SAMPLES: Readonly<Record<string, readonly KnownDifference[]>> = {
  "demo/docs/syntax/gfm.md": [
    {
      reason: "footnotes",
      differences: [
        "editor: link [^check]",
        "editor: link [^name]",
        "editor: link [^check]",
        "editor: link [^name]",
      ],
    },
  ],
  "demo/docs/syntax/material.md": [
    {
      reason: "tabs",
      differences: [
        "editor: code ```shell …",
        "editor: code ```shell …",
        "preview: fenced code ```shell …",
        "preview: fenced code ```shell …",
        "preview: admonition !!! note …",
      ],
    },
    // An abbreviation definition: *[HTML]: Hypertext Markup Language
    { reason: "references", differences: ["editor: link [HTML]"] },
  ],
  "findings/docs/forbidden-text.md": [
    {
      reason: "references",
      differences: ["editor: link [Identity]", "editor: link [A]", "editor: link [B]"],
    },
  ],
};

/** Edge cases on which both parsers agree. */
const CORPUS: Readonly<Record<string, readonly string[]>> = {
  headings: [
    "# A #\n\nSetext\n===\n\nB\n---\n",
    "#no\n\n####### seven\n\n#\n",
    "   # indented\n\n    # code\n",
    "# a *b* `c` [d](e)",
    "# a\r\n\r\n*b*\r\n\r\n| a |\r\n|---|\r\n| 1 |\r\n",
  ],
  emphasis: [
    "*a **b** c* __d__ _e_ snake_case_word 2*3*4",
    "***both*** **a*b**",
    "*a\nb*",
    '**"x"**y **日本**語',
    "\\*no\\* &amp; *a&nbsp;*",
    "*a*b *a*, **a**b",
    "**a [b](c) d**",
    "{++ins++} ==mark== **x**{.y} H~2~O x^2^ :smile:",
    'a <b>*c*</b> <!-- *d* --> <a href="x">*y*</a>',
    "<div>\n*a*\n</div>\n\n*b*",
    "<!--\n# x\n-->\n# y",
  ],
  strikethrough: ["~a~ ~~b~~", "~~a *b* c~~ ~ a ~", "~a~~ and ~~b~", "a~b~c"],
  "inline code": ["`a` ``b ` c`` `\nd`", "\\`x`", "*a `*` b*", "[`a]`](b)"],
  links: [
    '[a](b) [a](<b c> "t") [a]( b ) [a](b "t\nu")',
    "[x][y] [y] [y][]\n\n[y]: z",
    "![i](a.png) ![i][r]\n\n[r]: a.png",
    "<https://a.b> <a@b.c> https://a.b/c?d=e. www.a.b, x@y.z",
    "(https://a.b/c) https://a.b/(x) *https://a.b/*",
    "[a [b](c) d](e)",
    "[a]() []() [a\\]b](c) [a](b\\)c) [a](b(c)d)",
    "[a]: b\n*c*",
  ],
  "fenced code": [
    "```js\na\n```\n\n~~~\nb\n~~~\n",
    "```\nunclosed\n# no",
    "- a\n\n  ```\n  x\n  ```\n",
    "> ```\n> x\n\ny",
    "````\n```\n````",
    "```a`b\nx\n```",
  ],
  tables: [
    "| a | b |\n|---|---|\n| 1 | 2 |\n\ntext",
    "a | b\n- | -\n1 | 2\nno pipe\n\nx",
    "| a | b |\n|---|\n| 1 | 2 |",
    "text\n| a | b |\n|---|---|\n| 1 | 2 |",
    "> | a | b |\n> |---|---|\n> | 1 | 2 |",
    "- | a | b |\n  |---|---|\n  | 1 | 2 |",
    "| `a\\|b` | *c* |\n|---|---|\n| [x](y) | ~z~ |",
    "| a | b |\n|---|---|\n| 1 | 2 |\n# h",
  ],
  "task items": [
    "- [ ] a\n- [x] b\n- [X] c\n- [] d\n- [ ]\n",
    "1. [ ] a\n   - [x] b\n",
    "- [ ] a\n\n  para\n- [x] [l](b)\n",
    "[ ] no",
  ],
  admonitions: [
    "!!! note\n    body **b**\n\n    more\n\nafter",
    '??? tip "T"\n    - a\n    - b',
    "- a\n\n    !!! note\n        x\n",
    "!!! a\n    !!! b\n        x\n",
    "text\n!!! note\n    x",
    "!!! note\n\n    ```py\n    x\n    ```\n",
    "!!! note\n# h",
    "!!! note\n\tx *y*\n",
  ],
  "front matter": ["---\na: '*b*'\nc:\n  - '[x](y)'\n---\n# T\n", "---\n- a\n---\npara\n*b*"],
};

/** Minimal examples of every accepted difference. */
const KNOWN_IN_CORPUS: readonly (KnownDifference & { readonly text: string })[] = [
  {
    reason: "references",
    text: "[undefined] text[1]",
    differences: ["editor: link [undefined]", "editor: link [1]"],
  },
  { reason: "footnotes", text: "x[^1]\n\n[^1]: note", differences: ["editor: link [^1]"] },
  { reason: "tabs", text: '=== "Tab"\n\n    **x**\n', differences: ["preview: strong **x**"] },
  {
    reason: "lazyContinuation",
    text: "!!! note\n    a\nlazy",
    differences: ["editor: admonition !!! note …", "preview: admonition !!! note …"],
  },
  {
    reason: "quotedAdmonition",
    text: "> !!! note\n>     x\n",
    differences: ["editor: admonition !!! note …"],
  },
  {
    reason: "bareHost",
    text: "http://localhost:3000",
    differences: ["preview: link http://localhost:3000"],
  },
  {
    reason: "longTildeRun",
    text: "a ~~~b~~~",
    differences: ["editor: strikethrough ~~b~~~"],
  },
  {
    reason: "frontMatterFence",
    text: "---\na: |\n  ```\n---\n# T\n",
    differences: ["editor: fenced code ``` …", "preview: heading 1 # T"],
  },
];

describe("parity of the editor's parser with the checks and the preview", () => {
  it.each(pages)("samples/%s", (page) => {
    const known = (KNOWN_IN_SAMPLES[page] ?? []).flatMap(({ differences }) => differences);
    const text = readFileSync(join(SAMPLES, ...page.split("/")), "utf8");
    expect(parserDifferences(text).sort()).toEqual(known.sort());
  });

  it("lists known differences only for pages that exist", () => {
    expect(pages).toEqual(expect.arrayContaining(Object.keys(KNOWN_IN_SAMPLES)));
  });

  describe.each(Object.entries(CORPUS))("%s", (_, texts) => {
    it.each(texts)("%j", (text) => {
      expect(parserDifferences(text)).toEqual([]);
    });
  });

  it.each(KNOWN_IN_CORPUS)("known difference ($reason): $text", ({ text, differences }) => {
    expect(parserDifferences(text)).toEqual(differences);
  });

  it("has an example of every accepted reason", () => {
    expect(new Set(KNOWN_IN_CORPUS.map(({ reason }) => reason))).toEqual(
      new Set(Object.keys(REASONS)),
    );
  });

  it("notices a construct that only one side sees, and a different range", () => {
    // Guards the comparison itself: without these, a broken reader would make every test pass.
    expect(parserDifferences("[a] *b*")).toEqual(["editor: link [a]"]);
    expect(parserDifferences("http://localhost *b*")).toEqual(["preview: link http://localhost"]);
  });
});
