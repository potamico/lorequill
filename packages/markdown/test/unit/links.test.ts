import type { Nodes } from "mdast";
import { describe, expect, it } from "vitest";
import { extractHeadings, extractLinks, parseMarkdown, type MarkdownLink } from "../../src";
import { findContainers } from "../../src/containers";

function links(markdown: string): MarkdownLink[] {
  return extractLinks(parseMarkdown(markdown));
}

function destinations(markdown: string): string[] {
  return links(markdown).map(({ destination }) => destination);
}

describe("extractLinks", () => {
  it("finds inline links with titles and positions", () => {
    const [link] = links('Intro\n\nSee [the page](sub/page.md#part "Title") now.\n');
    expect(link).toMatchObject({
      kind: "inline",
      destination: "sub/page.md#part",
      title: "Title",
      start: { line: 3, column: 5, offset: 11 },
    });
  });

  it("reports reference links once, at their definition, even if unused", () => {
    const result = links(
      "[full][ref], [Ref][], [ref], [other][missing]\n\n[ref]: target.md\n[unused]: unused.md\n",
    );
    expect(result.map(({ kind, destination, label }) => [kind, destination, label])).toEqual([
      ["definition", "target.md", "ref"],
      ["definition", "unused.md", "unused"],
    ]);
  });

  it("recognizes angle-bracket destinations, escapes, and character references", () => {
    expect(destinations("[a](<with space.md>) [b](a\\(b\\).md) [c](a&amp;b.md)\n")).toEqual([
      "with space.md",
      "a(b).md",
      "a&b.md",
    ]);
  });

  it("keeps percent-encoding for the resolver", () => {
    expect(destinations("[a](with%20space.md)\n")).toEqual(["with%20space.md"]);
  });

  it("distinguishes autolinks", () => {
    expect(
      links("<https://example.com> and www.example.org and <a@example.com>\n").map(
        ({ kind, destination }) => [kind, destination],
      ),
    ).toEqual([
      ["autolink", "https://example.com"],
      ["autolink", "http://www.example.org"],
      ["autolink", "mailto:a@example.com"],
    ]);
  });

  it("ignores images, code spans, fenced code, and indented code", () => {
    const markdown = [
      "![image](pic.png) `[code](a.md)`",
      "",
      "```",
      "[fenced](b.md)",
      "```",
      "",
      "    [indented](c.md)",
      "",
      "[real](d.md)",
      "",
    ].join("\n");
    expect(destinations(markdown)).toEqual(["d.md"]);
  });

  it("finds links in lists, quotes, tables, and task items", () => {
    const markdown = [
      "- [x] [task](a.md)",
      "> [quote](b.md)",
      "",
      "| A |",
      "| - |",
      "| [cell](c.md) |",
      "",
    ].join("\n");
    expect(destinations(markdown)).toEqual(["a.md", "b.md", "c.md"]);
  });

  it("does not parse front matter as Markdown", () => {
    expect(destinations("---\nlink: '[x](front.md)'\n---\n[body](body.md)\n")).toEqual(["body.md"]);
  });

  it("does not guess links from unsupported syntax", () => {
    expect(destinations("[[wikilink]] and [text] (spaced.md) and [undefined][nope]\n")).toEqual([]);
  });

  it("handles CRLF line endings", () => {
    const [link] = links("Line one\r\n[a](a.md)\r\n");
    expect(link?.start).toMatchObject({ line: 2, column: 1, offset: 10 });
  });
});

describe("Material for MkDocs containers", () => {
  it("parses admonition bodies as Markdown, with exact positions", () => {
    const markdown = '# Title\n\n!!! note "Note"\n    See [inside](inside.md).\n';
    const [link] = links(markdown);
    expect(link?.destination).toBe("inside.md");
    expect(link?.start).toMatchObject({ line: 4, column: 9 });
    expect(markdown.slice(link?.start.offset, link?.end.offset)).toBe("[inside](inside.md)");
  });

  it("supports collapsible blocks, tabs, and nesting", () => {
    const markdown = [
      "??? tip",
      "    [details](a.md)",
      "",
      '???+ warning "Open"',
      '    === "Tab"',
      "",
      "        [nested](b.md)",
      "",
      '=== "Other"',
      "    [tab](c.md)",
      "",
    ].join("\n");
    const result = links(markdown);
    expect(result.map(({ destination }) => destination)).toEqual(["a.md", "b.md", "c.md"]);
    for (const link of result) {
      expect(markdown.slice(link.start.offset, link.end.offset)).toMatch(/^\[\w+\]\([abc]\.md\)$/);
    }
  });

  it("keeps fenced code inside an admonition as code", () => {
    const markdown = "!!! note\n    ```\n    [code](a.md)\n    ```\n    [real](b.md)\n";
    expect(destinations(markdown)).toEqual(["b.md"]);
  });

  it("ends the body at the first line that is not indented", () => {
    const markdown = "!!! note\n    [inside](a.md)\n\n[outside](b.md)\n";
    const document = parseMarkdown(markdown);
    expect(document.root.children.map(({ type }) => type)).toEqual(["container", "paragraph"]);
    expect(extractLinks(document).map(({ destination }) => destination)).toEqual(["a.md", "b.md"]);
  });

  it("continues the body with indented blocks after blank lines, like Python-Markdown", () => {
    const markdown = "!!! note\n    First\n\n    [still inside](a.md)\n";
    const [container] = parseMarkdown(markdown).root.children;
    expect(container?.type).toBe("container");
    expect(destinations(markdown)).toEqual(["a.md"]);
  });

  it("ignores markers inside fenced code and requires a type or a quoted tab title", () => {
    const markdown = "```\n!!! note\n    [code](a.md)\n```\n\n!!!\n    [x](b.md)\n\nTitle\n===\n";
    const document = parseMarkdown(markdown);
    expect(document.root.children.some(({ type }) => type === "container")).toBe(false);
    expect(extractHeadings(document).map(({ text }) => text)).toEqual(["Title"]);
  });

  it("treats an indented marker as code outside lists and as a container inside them", () => {
    expect(destinations("Text\n\n    !!! note\n        [code](a.md)\n")).toEqual([]);
    expect(destinations("- item\n\n    !!! note\n        [inside](a.md)\n")).toEqual(["a.md"]);
  });

  it("records kind, marker, type, and title", () => {
    const [container] = parseMarkdown('???+ warning "Achtung"\n    Text\n').root.children;
    expect(container).toMatchObject({
      type: "container",
      kind: "details",
      marker: "???+",
      containerType: "warning",
      title: "Achtung",
    });
  });

  describe("in quotes", () => {
    /** The tree as nested type names, with the source text of every link. */
    function outline(markdown: string): string {
      const describeNode = (node: Nodes): string => {
        if (node.type === "link") {
          return markdown.slice(node.position?.start.offset, node.position?.end.offset);
        }
        const children = "children" in node ? node.children.map(describeNode) : [];
        return children.length === 0 ? node.type : `${node.type}(${children.join(" ")})`;
      };
      return parseMarkdown(markdown).root.children.map(describeNode).join(" ");
    }

    const LINK = "[a](a.md)";

    it.each([
      ["body", `> !!! note\n>     ${LINK}\n`, `blockquote(container(paragraph(${LINK})))`],
      [
        "body after a blank line",
        `> !!! note\n>\n>     ${LINK}\n`,
        `blockquote(container(paragraph(${LINK})))`,
      ],
      [
        "text around it",
        `> x\n>\n> !!! note\n>     ${LINK}\n>\n> y\n\nz\n`,
        `blockquote(paragraph(text) container(paragraph(${LINK})) paragraph(text)) paragraph(text)`,
      ],
      [
        "no space after the mark",
        `>!!! note\n>     ${LINK}`,
        `blockquote(container(paragraph(${LINK})))`,
      ],
      ["CRLF", `> !!! note\r\n>\r\n>     ${LINK}\r\n`, `blockquote(container(paragraph(${LINK})))`],
      ["content tab", `> === "A"\n>     ${LINK}\n`, `blockquote(container(paragraph(${LINK})))`],
      [
        "nested containers",
        `> !!! note\n>     ??? tip\n>\n>         ${LINK}\n`,
        `blockquote(container(container(paragraph(${LINK}))))`,
      ],
      [
        "two containers",
        `> !!! note\n>     ${LINK}\n>\n> !!! tip\n>     ${LINK}\n`,
        `blockquote(container(paragraph(${LINK})) container(paragraph(${LINK})))`,
      ],
      [
        "nested quotes",
        `> > !!! note\n> >\n> >     ${LINK}\n`,
        `blockquote(blockquote(container(paragraph(${LINK}))))`,
      ],
      [
        "a quote in a container",
        `!!! note\n    > !!! tip\n    >\n    >     ${LINK}\n`,
        `container(blockquote(container(paragraph(${LINK}))))`,
      ],
      [
        "a quote in a list item",
        `- x\n\n    > !!! note\n    >\n    >     ${LINK}\n`,
        `list(listItem(paragraph(text) blockquote(container(paragraph(${LINK})))))`,
      ],
      [
        "a list in a quote",
        `> - x\n>\n>     !!! note\n>\n>         ${LINK}\n`,
        `blockquote(list(listItem(paragraph(text) container(paragraph(${LINK})))))`,
      ],
      [
        "a fence in the quote",
        `> \`\`\`\n> !!! note\n>     ${LINK}\n> \`\`\`\n`,
        "blockquote(code)",
      ],
      ["a fence around the quote", `\`\`\`\n> !!! note\n>     ${LINK}\n\`\`\`\n`, "code"],
      [
        "an indented code block",
        `x\n\n    > !!! note\n    >     ${LINK}\n`,
        "paragraph(text) code",
      ],
      [
        "an indented line without a mark",
        `> !!! note\n>     x\n    ${LINK}\n\ny\n`,
        `blockquote(container(paragraph(text ${LINK}))) paragraph(text)`,
      ],
      [
        "an indented line without a mark in nested quotes",
        `> > !!! note\n> >     x\n    ${LINK}\n`,
        `blockquote(blockquote(container(paragraph(text ${LINK}))))`,
      ],
      [
        "a container after a quote in a list item",
        `- x\n\n    > y\n    !!! note\n        ${LINK}\n`,
        `list(listItem(paragraph(text) blockquote(paragraph(text)) container(paragraph(${LINK}))))`,
      ],
      [
        "a line without a mark ends the container",
        `> !!! note\n>     x\n\n${LINK}\n`,
        `blockquote(container(paragraph(text))) paragraph(${LINK})`,
      ],
    ])("%s", (_name, markdown, expected) => {
      expect(outline(markdown)).toBe(expected);
    });

    it("reports exact positions of the container and of headings in it", () => {
      const markdown = "Text\n\n> !!! note\n>\n>     ## Inside\n>\n> after\n";
      const document = parseMarkdown(markdown);
      const [, quote] = document.root.children;
      const container = quote?.type === "blockquote" ? quote.children[0] : undefined;
      expect(
        markdown.slice(container?.position?.start.offset, container?.position?.end.offset),
      ).toBe("!!! note\n>\n>     ## Inside");
      expect(container?.position?.start).toMatchObject({ line: 3, column: 3 });
      expect(extractHeadings(document)).toMatchObject([{ text: "Inside" }]);
    });

    it("stops looking for containers 100 quotes deep", () => {
      // Deeper quotes are not scanned, so that no text can exhaust the call stack. micromark
      // itself reaches the limit of the call stack at a few thousand quotes, depending on the
      // platform, so the limit is checked directly.
      const nested = (depth: number): string => {
        const marks = "> ".repeat(depth);
        return `${marks}!!! note\n${marks}    x\n`;
      };
      expect(findContainers(nested(100))).toHaveLength(1);
      expect(findContainers(nested(101))).toEqual([]);
      expect(() => parseMarkdown(nested(1000))).not.toThrow();
    });

    it("keeps reference links of the quote outside the container", () => {
      const markdown = "> [x][r]\n>\n> !!! note\n>     y\n\n[r]: a.md\n";
      expect(destinations(markdown)).toContain("a.md");
    });
  });
});
