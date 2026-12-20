import { TAB_MARKER } from "@lorequill/markdown/containers";
import { containerSyntax } from "./container-syntax";

/** Material for MkDocs content tabs (`=== "Title"`) for the CodeMirror Markdown parser. */
export const contentTabSyntax = containerSyntax("ContentTab", TAB_MARKER);

/** The title in a marker line such as `===+ "Title"`; `undefined` if it is not one. */
export function readTabTitle(text: string): string | undefined {
  return TAB_MARKER.exec(text.trim())?.[2];
}
