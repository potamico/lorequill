import type { Diagnostic } from "@codemirror/lint";
import type { Text } from "@codemirror/state";
import type { EditorDiagnostic } from "./protocol";
import { offsetOf } from "./sync-client";

/**
 * The host's diagnostics with offsets in the editor's document. Those outside the document are
 * left out: the host may have computed them for an older text.
 */
export function toLintDiagnostics(
  doc: Text,
  diagnostics: readonly EditorDiagnostic[],
): Diagnostic[] {
  const converted: Diagnostic[] = [];
  for (const diagnostic of diagnostics) {
    const from = offsetOf(doc, diagnostic.from);
    const to = offsetOf(doc, diagnostic.to);
    if (from !== undefined && to !== undefined && from <= to) {
      converted.push({
        from,
        to,
        severity: diagnostic.severity,
        message: diagnostic.message,
        ...(diagnostic.source === undefined ? {} : { source: diagnostic.source }),
      });
    }
  }
  return converted;
}
