import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import type { LanguageSupport } from "@codemirror/language";
import { admonitionSyntax } from "./admonition-syntax";
import { codeLanguages } from "./code-languages";
import { contentTabSyntax } from "./content-tab-syntax";
import { frontMatterSyntax } from "./front-matter-syntax";
import { singleTildeStrikethrough } from "./strikethrough-syntax";

/**
 * Markdown as the page editor parses it (Lezer). It only drives the display and the editing aids;
 * `parseMarkdown` (micromark) is authoritative for everything that counts (decision D39).
 * `parser-parity.test.ts` compares the two.
 */
export function editorMarkdown(): LanguageSupport {
  // Fenced code blocks are parsed with the language named in their info string (§8).
  // Strikethrough takes one or two tildes, as in GFM and the preview.
  const support: LanguageSupport = markdown({
    base: markdownLanguage,
    addKeymap: true,
    extensions: [
      frontMatterSyntax(() => support.language.parser),
      admonitionSyntax,
      contentTabSyntax,
      singleTildeStrikethrough,
    ],
    codeLanguages: codeLanguages(),
  });
  return support;
}
