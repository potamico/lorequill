import * as assert from "node:assert/strict";
import * as vscode from "vscode";
import { findExtension } from "../support";

interface WalkthroughStep {
  readonly id: string;
  readonly description: string;
}

/** The commands that the buttons of the walkthrough steps run. */
function stepCommands(): string[] {
  const extension = findExtension();
  const manifest = extension.packageJSON as {
    contributes: { walkthroughs: { steps: WalkthroughStep[] }[] };
  };
  // VS Code replaces the %key% placeholders in packageJSON with the texts of the display language.
  const descriptions = manifest.contributes.walkthroughs.flatMap(({ steps }) =>
    steps.map(({ description }) => description),
  );
  return descriptions.flatMap((text) =>
    [...text.matchAll(/\(command:([\w.]+)\)/g)].map((match) => match[1] ?? ""),
  );
}

suite("Getting-started walkthrough", () => {
  test("runs only commands that exist in VS Code", async () => {
    await findExtension().activate();
    const registered = new Set(await vscode.commands.getCommands(false));
    const commands = stepCommands();
    assert.equal(commands.length, 6);
    for (const command of commands) {
      assert.ok(registered.has(command), `${command} is registered`);
    }
  });
});
