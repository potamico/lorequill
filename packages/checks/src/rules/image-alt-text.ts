import { visit } from "@lorequill/markdown";
import type { ImageAltTextRule } from "@lorequill/profile";
import type { RuleContext } from "../context";

// An attribute list right after the image, as Python-Markdown's attr_list reads it: `{ ... }` or
// `{: ... }` with no space before the brace.
const ATTRIBUTE_LIST = /^\{:?([^}\n]*)\}/;
// `role=presentation` or `role=none`, with or without quotes: the HTML way to say "decorative".
const DECORATIVE = /(?:^|\s)role=(["']?)(?:presentation|none)\1(?=\s|$)/;

/**
 * `image-alt-text` (#69): every image of an included page has an alternative text, so screen
 * readers can describe it. Images in code and raw HTML are not Markdown images and are not
 * checked. A decorative image is marked explicitly with an attribute list right after it, for
 * example `![](divider.png){ role="presentation" }`; MkDocs needs the `attr_list` extension.
 */
export async function checkImageAltText(
  _rule: ImageAltTextRule,
  context: RuleContext,
): Promise<void> {
  for (const page of context.pages) {
    await context.checkpoint();
    const document = page.document();
    visit(document.root, (node) => {
      if ((node.type !== "image" && node.type !== "imageReference") || !node.position) {
        return;
      }
      if ((node.alt ?? "").trim() !== "") {
        return;
      }
      const { start, end } = node.position;
      const after = ATTRIBUTE_LIST.exec(document.text.slice(end.offset ?? 0));
      if (after?.[1] !== undefined && DECORATIVE.test(after[1].trim())) {
        return;
      }
      context.report({
        code: "image-alt-text/missing",
        params: { image: node.type === "image" ? node.url : `[${node.label ?? node.identifier}]` },
        path: page.path,
        line: start.line,
        column: start.column,
        endLine: end.line,
        endColumn: end.column,
      });
    });
  }
}
