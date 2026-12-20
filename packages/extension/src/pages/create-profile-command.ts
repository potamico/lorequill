import { PROFILE_RELATIVE_PATH } from "@lorequill/profile";
import * as vscode from "vscode";
import {
  contentRootProblem,
  newProfileText,
  normalizeContentRoot,
  profileExists,
  proposeContentRoot,
  writeNewProfile,
} from "../core/create-profile";
import type { Translate } from "../core/i18n";

export const CREATE_PROFILE_COMMAND = "lorequill.createProfile";

/** What profile creation asks; replaced by scripted answers in integration tests. */
export interface CreateProfilePrompts {
  /** One of several folders without a profile. */
  chooseFolder(
    folders: readonly vscode.WorkspaceFolder[],
  ): Promise<vscode.WorkspaceFolder | undefined>;
  /** Confirms or edits the content root; `validate` describes a problem with a directory. */
  askContentRoot(
    proposed: string,
    validate: (value: string) => Promise<string | undefined>,
  ): Promise<string | undefined>;
}

/**
 * Creates a minimal `.lorequill/config.yaml` in a workspace folder, the step from plain to managed
 * editing (decision D38), and opens it in the text editor. An existing profile is opened instead,
 * never overwritten.
 *
 * `created` reports the new profile directly: VS Code's file watcher can miss the file while it
 * restarts, for example when the Git extension has just opened a repository.
 *
 * The command can be what activates the extension, so it looks at the files and does not rely on
 * folder models, which may not be loaded yet.
 */
export async function createProfile(
  translate: Translate,
  created: (profile: vscode.Uri) => void,
  folderUri?: unknown,
  prompts: CreateProfilePrompts = new VsCodeCreateProfilePrompts(translate),
): Promise<vscode.Uri | undefined> {
  if (!vscode.workspace.isTrusted) {
    return undefined;
  }
  const folder = await chooseFolder(translate, folderUri, prompts);
  if (!folder) {
    return undefined;
  }
  const root = folder.uri.fsPath;
  const uri = vscode.Uri.joinPath(folder.uri, ...PROFILE_RELATIVE_PATH.split("/"));
  if (await profileExists(root)) {
    await showExisting(translate, folder, uri);
    return undefined;
  }

  const validate = async (value: string): Promise<string | undefined> => {
    const contentRoot = normalizeContentRoot(value);
    const problem = await contentRootProblem(root, contentRoot);
    return problem && translate(`newprofile.root.${problem}`, { root: contentRoot });
  };
  const entered = await prompts.askContentRoot(await proposeContentRoot(root), validate);
  if (entered === undefined) {
    return undefined;
  }
  const problem = await validate(entered);
  const text = newProfileText(normalizeContentRoot(entered));
  if (problem !== undefined || text === undefined) {
    void vscode.window.showErrorMessage(problem ?? translate("newprofile.failed"));
    return undefined;
  }

  const result = await writeNewProfile(root, text);
  switch (result) {
    case "created":
      created(uri);
      await vscode.window.showTextDocument(uri);
      return uri;
    case "exists":
      await showExisting(translate, folder, uri);
      return undefined;
    case "outside":
    case "failed":
      void vscode.window.showErrorMessage(
        translate(result === "outside" ? "newprofile.outside" : "newprofile.failed"),
      );
      return undefined;
  }
}

async function showExisting(
  translate: Translate,
  folder: vscode.WorkspaceFolder,
  uri: vscode.Uri,
): Promise<void> {
  void vscode.window.showInformationMessage(
    translate("newprofile.exists", { folder: folder.name }),
  );
  try {
    await vscode.window.showTextDocument(uri);
  } catch {
    // Something other than a readable file; the Pages view describes the problem.
  }
}

async function chooseFolder(
  translate: Translate,
  folderUri: unknown,
  prompts: CreateProfilePrompts,
): Promise<vscode.WorkspaceFolder | undefined> {
  const local = (vscode.workspace.workspaceFolders ?? []).filter(
    ({ uri }) => uri.scheme === "file",
  );
  if (folderUri instanceof vscode.Uri) {
    return local.find(({ uri }) => uri.toString() === folderUri.toString());
  }
  if (local.length <= 1) {
    if (!local[0]) {
      void vscode.window.showWarningMessage(translate("newprofile.noFolder"));
    }
    return local[0];
  }
  const existing = await Promise.all(local.map(({ uri }) => profileExists(uri.fsPath)));
  const candidates = local.filter((_, index) => existing[index] === false);
  if (candidates.length === 0) {
    void vscode.window.showInformationMessage(translate("newprofile.allExist"));
    return undefined;
  }
  // Also a single candidate is confirmed: the author may have another folder in mind.
  return prompts.chooseFolder(candidates);
}

/** The profile creation dialogs as VS Code shows them. */
class VsCodeCreateProfilePrompts implements CreateProfilePrompts {
  constructor(private readonly translate: Translate) {}

  async chooseFolder(
    folders: readonly vscode.WorkspaceFolder[],
  ): Promise<vscode.WorkspaceFolder | undefined> {
    const picked = await vscode.window.showQuickPick(
      folders.map((folder) => ({ label: folder.name, folder })),
      { title: this.translate("newprofile.chooseFolder") },
    );
    return picked?.folder;
  }

  async askContentRoot(
    proposed: string,
    validate: (value: string) => Promise<string | undefined>,
  ): Promise<string | undefined> {
    return vscode.window.showInputBox({
      title: this.translate("newprofile.title"),
      prompt: this.translate("newprofile.rootPrompt"),
      value: proposed,
      validateInput: validate,
    });
  }
}
