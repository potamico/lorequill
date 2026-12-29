import * as vscode from "vscode";
import {
  cleanUp,
  getLatest,
  syncLogCode,
  type BranchUpdate,
  type CleanUpOutcome,
  type CleanUpPlan,
  type GetLatestOutcome,
  type SyncFacts,
  type SyncPorts,
} from "../core/git/sync-flow";
import { readHead } from "../core/git/repository";
import type { RemoteFacts } from "../core/host/submit";
import type { MessageKey, Translate } from "../core/i18n";
import type { Logger } from "../core/logger";
import type { RepositoryBinding } from "../git/git-adapter";
import type { BoundFolder, RepositoryContext } from "../git/repository-context";
import type { ReviewStore } from "./review-status";
import { pushErrorOf } from "./submit-service";

export const GET_LATEST_COMMAND = "lorequill.getLatest";
export const CLEAN_UP_COMMAND = "lorequill.cleanUp";

/** What the two commands ask the author; replaced by scripted answers in tests. */
export interface SyncPrompts {
  /** The remote to use, among several; `undefined` when cancelled. */
  chooseRemote(remotes: readonly RemoteFacts[]): Promise<string | undefined>;
  /** Asks before switching to the base branch and deleting the local branch. */
  confirmCleanUp(plan: CleanUpPlan): Promise<boolean>;
}

/**
 * `Get Latest Changes` and `Clean Up After Merge` (#70) in VS Code. Fetch and checkout run through
 * the Git extension, so the author's credentials and VS Code's prompts apply; fast-forwards and ref
 * updates run through Git itself ({@link getLatest}, {@link cleanUp}). Both work with any Git
 * remote (GitHub, GitLab, Gitea, plain SSH, a local path) and never ask a host or sign in.
 */
export class SyncService {
  constructor(
    private readonly repositories: RepositoryContext,
    private readonly store: ReviewStore,
    private readonly translate: Translate,
    private readonly logger: Logger,
    private readonly prompts: SyncPrompts = new VsCodeSyncPrompts(translate),
  ) {}

  async getLatest(
    folder?: string,
    prompts: SyncPrompts = this.prompts,
  ): Promise<GetLatestOutcome | undefined> {
    const bound = await this.repositories.resolve(folder);
    if (!bound) {
      return undefined;
    }
    const outcome = await this.withProgress("sync.progress.getLatest", async () =>
      getLatest(await this.facts(bound), this.ports(bound.binding, prompts)),
    );
    const repository = bound.binding.repository;
    await repository.status();
    if (outcome.kind === "done") {
      // Shown in the status bar until the branch is cleaned up or gets new commits.
      const head = await readHead(bound.binding.git);
      if (head.kind === "branch" && head.branch !== outcome.base) {
        await this.store.setMerged(
          repository.rootUri,
          head.branch,
          outcome.merged ? head.commit : undefined,
        );
      }
    }
    this.logger.info("get-latest", { result: syncLogCode(outcome) });
    this.reportGetLatest(outcome);
    return outcome;
  }

  async cleanUp(
    folder?: string,
    prompts: SyncPrompts = this.prompts,
  ): Promise<CleanUpOutcome | undefined> {
    const bound = await this.repositories.resolve(folder);
    if (!bound) {
      return undefined;
    }
    const { binding } = bound;
    const outcome = await cleanUp(await this.facts(bound), {
      ...this.ports(binding, prompts),
      confirm: (plan) => prompts.confirmCleanUp(plan),
    });
    await binding.repository.status();
    if (outcome.kind === "cleaned" && outcome.deleted) {
      await this.store.clearReview(binding.repository.rootUri, outcome.branch);
    }
    this.logger.info("clean-up", { result: syncLogCode(outcome) });
    this.reportCleanUp(outcome);
    return outcome;
  }

  private async facts({ binding, profile }: BoundFolder): Promise<SyncFacts> {
    const repository = binding.repository;
    await repository.status();
    const state = repository.state;
    return {
      head: await readHead(binding.git),
      baseBranch: profile.review?.base_branch,
      conflicted: state.mergeChanges.length > 0,
      remotes: state.remotes.flatMap(({ name, pushUrl, fetchUrl }) => {
        const url = fetchUrl ?? pushUrl;
        return url === undefined ? [] : [{ name, url }];
      }),
      upstream: state.HEAD?.upstream,
    };
  }

  private ports(binding: RepositoryBinding, prompts: SyncPrompts): SyncPorts {
    const repository = binding.repository;
    return {
      git: binding.git,
      chooseRemote: (remotes) => prompts.chooseRemote(remotes),
      fetch: async (remote) => {
        try {
          await repository.fetch(remote);
        } catch (error) {
          throw pushErrorOf(error);
        }
      },
      checkout: (branch) => repository.checkout(branch),
    };
  }

  private withProgress<T>(title: MessageKey, task: () => Promise<T>): Thenable<T> {
    return vscode.window.withProgress(
      { location: vscode.ProgressLocation.Notification, title: this.translate(title) },
      task,
    );
  }

  private reportGetLatest(outcome: GetLatestOutcome): void {
    if (outcome.kind !== "done") {
      this.reportProblem(outcome);
      return;
    }
    const parts: string[] = [];
    const details: string[] = [];
    const problems: boolean[] = [];
    const describe = (name: string, update: BranchUpdate, isBase: boolean): void => {
      parts.push(this.updateText(name, update));
      // Commits of the author's own branch that are not pushed yet are normal; on the base branch
      // they belong on a branch of their own.
      if (update.kind === "ahead" && isBase) {
        parts.push(this.translate("sync.baseAheadHint"));
      }
      problems.push(
        update.kind !== "up-to-date" &&
          update.kind !== "updated" &&
          (isBase || update.kind !== "ahead"),
      );
      if (update.kind === "refused" && update.detail.trim() !== "") {
        details.push(update.detail.trim().slice(0, 2000));
      }
    };
    if (outcome.baseUpdate) {
      describe(outcome.base, outcome.baseUpdate, true);
    }
    if (outcome.branch) {
      describe(outcome.branch.name, outcome.branch.update, false);
    }
    if (parts.length === 0) {
      parts.push(this.translate("sync.fetched"));
    }
    const actions: string[] = [];
    const cleanUpLabel = this.translate("sync.cleanUp");
    if (outcome.merged && outcome.branch) {
      parts.push(
        this.translate("sync.mergedHint", { branch: outcome.branch.name, base: outcome.base }),
      );
      actions.push(cleanUpLabel);
    }
    const message = parts.join(" ");
    const options = details.length === 0 ? {} : { modal: true, detail: details.join("\n\n") };
    const shown = problems.includes(true)
      ? vscode.window.showWarningMessage(message, options, ...actions)
      : vscode.window.showInformationMessage(message, options, ...actions);
    void shown.then((choice) => {
      if (choice === cleanUpLabel) {
        void vscode.commands.executeCommand(CLEAN_UP_COMMAND);
      }
    });
  }

  private reportCleanUp(outcome: CleanUpOutcome): void {
    switch (outcome.kind) {
      case "cancelled":
        return;
      case "on-base":
        void vscode.window.showInformationMessage(
          this.translate("sync.cleanUp.onBase", { base: outcome.base }),
        );
        return;
      case "not-merged":
        void vscode.window.showWarningMessage(
          this.translate("sync.cleanUp.notMerged", { branch: outcome.branch, base: outcome.base }),
        );
        return;
      case "checkout-failed":
        void vscode.window.showErrorMessage(
          this.translate("sync.cleanUp.checkoutFailed", { base: outcome.base }),
          outcome.detail === "" ? {} : { modal: true, detail: outcome.detail },
        );
        return;
      case "cleaned": {
        const parts = [
          this.translate(outcome.deleted ? "sync.cleanUp.done" : "sync.cleanUp.kept", {
            branch: outcome.branch,
            base: outcome.base,
          }),
        ];
        const { baseUpdate } = outcome;
        if (baseUpdate.kind !== "up-to-date") {
          parts.push(this.updateText(outcome.base, baseUpdate));
        }
        const problem =
          !outcome.deleted || (baseUpdate.kind !== "up-to-date" && baseUpdate.kind !== "updated");
        const detail = baseUpdate.kind === "refused" ? baseUpdate.detail.trim() : "";
        const options = detail === "" ? {} : { modal: true, detail: detail.slice(0, 2000) };
        void (problem
          ? vscode.window.showWarningMessage(parts.join(" "), options)
          : vscode.window.showInformationMessage(parts.join(" "), options));
        return;
      }
      default:
        this.reportProblem(outcome);
    }
  }

  private updateText(name: string, update: BranchUpdate): string {
    return this.translate(`sync.update.${update.kind}` as MessageKey, {
      name,
      commits: update.kind === "updated" ? update.commits : 0,
    });
  }

  private reportProblem(outcome: GetLatestOutcome | CleanUpOutcome): void {
    if (outcome.kind === "blocked") {
      void vscode.window.showWarningMessage(
        this.translate(`sync.blocked.${outcome.reason}` as MessageKey, {
          base: outcome.base ?? "",
        }),
      );
    } else if (outcome.kind === "fetch-failed") {
      const failure = outcome.failure === "rejected" ? "failed" : outcome.failure;
      const detail = outcome.detail.trim().slice(0, 2000);
      void vscode.window.showErrorMessage(
        this.translate(`sync.fetch.${failure}` as MessageKey),
        detail === "" ? {} : { modal: true, detail },
      );
    }
  }
}

/** The dialogs as VS Code shows them. */
export class VsCodeSyncPrompts implements SyncPrompts {
  constructor(private readonly translate: Translate) {}

  async chooseRemote(remotes: readonly RemoteFacts[]): Promise<string | undefined> {
    return (
      await vscode.window.showQuickPick(
        remotes.map(({ name, url }) => ({ label: name, description: url })),
        { title: this.translate("submit.chooseRemote") },
      )
    )?.label;
  }

  async confirmCleanUp(plan: CleanUpPlan): Promise<boolean> {
    const go = this.translate("sync.cleanUp.confirm");
    const choice = await vscode.window.showInformationMessage(
      this.translate("sync.cleanUp.title", { branch: plan.branch, base: plan.base }),
      {
        modal: true,
        detail: [
          this.translate("sync.cleanUp.contained", { branch: plan.branch, base: plan.base }),
          this.translate("sync.cleanUp.detail", {
            branch: plan.branch,
            base: plan.base,
            remote: plan.remote,
          }),
        ].join("\n\n"),
      },
      go,
    );
    return choice === go;
  }
}
