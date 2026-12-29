# Changelog

All notable changes to Lorequill are listed here. Every release has one version for the extension,
the check engine, the CLI, and the GitHub Action. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow
[Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added

- The walkthrough **Get Started with Lorequill** on VS Code's Welcome page leads through opening
  the repository, creating a profile, editing and checking a page, committing, and submitting for
  review, in English and German (#72).

## [0.7.0] - 2026-12-29

### Added

- **Get Latest Changes** brings the base branch, and the current branch, up to date with the
  remote by fast-forward only, and never discards local changes. **Clean Up After Merge** switches
  to the updated base branch and deletes the local branch, once Git proves that all its changes
  are on the base branch, also after a squash merge; until then, the status bar shows the branch
  as merged. Both work with any Git remote, such as GitHub, GitLab, Gitea, or SSH (#70).

### Fixed

- After **Submit for Review** moved commits from the base branch to a new branch, the status bar
  link to the pull request was kept for the base branch instead of the new branch.

## [0.6.0] - 2026-12-29

### Added

- **Insert admonition or tabs** in the toolbar of the page editor and in the command palette
  inserts a Material for MkDocs admonition, a collapsible block, or two content tabs, with the
  selected lines as content (#71).
- Pasting a screenshot or dropping images into the page editor stores the image next to the page,
  or in the directory set by the new profile key `content.images`, and inserts its link with the
  alt text selected. Images dropped from the Explorer that already lie in the content root are
  linked where they are (#68).
- **Edit** shows local images below the line of their Markdown, loaded like those of the preview:
  only from the content root, never from the internet.
- New check rule `image-alt-text` reports images without an alt text; a decorative image is
  marked with `{ role="presentation" }` right after it. New profiles include it (#69).

### Fixed

- A horizontal rule or table inserted on an empty line right below text is now kept apart from it
  by a blank line. A horizontal rule there turned the text above into a heading.

## [0.5.1] - 2026-12-21

### Added

- The Marketplace and Open VSX page shows a screenshot of the page editor.

### Fixed

- A Git hook or credential helper that hangs no longer keeps **Commit** or another Git action
  waiting past its time limit.
- Unsaved changes to a page whose file name starts with two dots, such as `..notes.md`, are now
  checked, and on Windows, a file on another drive no longer counts as part of a workspace folder.

### Security

- **Submit for review** takes the GitHub Enterprise Server only from `github-enterprise.uri` in your
  user settings. A value in the workspace settings, which come with the repository, is ignored.
- A Ctrl+click on a link no longer opens a file that a symbolic link leads out of the folder.

## [0.5.0] - 2026-12-20

### Added

- **Lorequill: Create Profile** in the command palette, also offered in the Pages view of a folder
  without a profile, asks for the directory with the pages and creates a minimal
  `.lorequill/config.yaml`. An existing profile is never overwritten.

### Changed

- `Edit` shows content tabs (`=== "Title"`) with their title and their content as rendered Markdown,
  below each other, instead of as source.

### Fixed

- A code fence or other Markdown syntax in the front matter no longer changes how the Lorequill
  editor shows the page below it.
- The Lorequill editor no longer strikes through text between three or more tildes, like the preview.
- Checks, links, anchors, and the preview recognize admonitions, collapsible blocks, and content tabs
  inside a quote (`> !!! note`), as MkDocs does. Links and headings in them are now checked.
- `Edit` shows nested quotes with one bar per level, like the preview.
- `Edit` indents an admonition in a list item like the item's text.
- A click on the title of an admonition in `Edit` shows its source for editing.
- Aligning a table column left, center, or right shows in `Edit` at once, not only after the page is
  opened again.

### Security

- The VSIX of a release is built by GitHub Actions and has a build provenance attestation:
  `gh attestation verify vscode-lorequill-<version>.vsix --repo potamico/lorequill` shows that it
  was built from the tagged commit. Publishing to the Marketplace and Open VSX checks it.

## [0.4.0] - 2026-12-20

### Added

- The page editor works without a profile: **Open in Lorequill Editor** in the Explorer context
  menu and the command palette opens any Markdown file with the editor, Outline, Properties, and
  link completion for the Markdown files of the folder. Pages, checks, Commit, and Submit for
  Review still need a profile and no longer appear without one.

### Changed

- The Pages view of a folder without a profile explains what a profile adds and links to the
  getting-started page, instead of showing a warning.
- The preview of a Markdown file outside the content root shows images from its workspace folder.

### Fixed

- Deleting or renaming the `.lorequill` directory as a whole is noticed like deleting the profile.

### Security

- Updated the bundled `minimatch` to 11.0.10, which fixes slow compilation of long wildcard
  patterns (GHSA-cf2h-pxjq-68xw), unbounded memory use of its pattern cache (GHSA-hqmv-qgp3-jx75),
  and wrong escaping of literal text (GHSA-c859-jr93-m5j4).

## [0.3.1] - 2026-11-17

### Changed

- A click on a table cell puts the caret where the cell was clicked, also in formatted text,
  instead of at the end of the cell.

## [0.3.0] - 2026-11-14

### Added

- Documentation site at <https://lorequill.potamico.org/>, built from `docs/`, with getting started
  and references for the profile, the checks, and the CI Action.
- Tables are edited as a grid in the page editor: click a cell and type. Tab, Shift+Tab, Enter,
  and the arrow keys move between cells and add rows, and the Markdown of the table stays aligned.
  The context menu of a cell, the table button, and the command palette offer table tools to
  insert, delete, and move rows and columns, set a column's alignment, align the table, and delete
  it.
- Extension icon for the Marketplace, Open VSX, and the Extensions view.

### Changed

- The extension is listed in the Marketplace and Open VSX categories "Linters" and "Other"
  instead of only "Other".

### Fixed

- A profile saved while Lorequill was reading it, for example by an editor that empties the file
  before writing it, could leave the folder showing "The profile is empty" until the next change.
  The profile is now read again when it changed during reading.
- The page editor shows text between single tildes (`~text~`) as struck through, as GFM and the
  preview do; before, only double tildes were. The strikethrough button removes both forms.

## [0.2.0] - 2026-11-14

First release. The extension is "Lorequill – Structured Knowledge Documentation", with the
identifier `potamico.vscode-lorequill`.

### Added

- **Repository profile** `.lorequill/config.yaml` with a JSON schema: content root, include,
  exclude, and draft patterns, base branch, page collections with fields, widgets, templates, and
  defaults, stable links, and check rules. Profiles are data only. With the YAML extension, VS Code
  completes and validates the profile while you type.
- **Pages** view with titles from front matter, first heading, or file name, **Filter Pages...**,
  **New Page** with collection templates, and a **Draft** mark for pages in `content.drafts`.
- **Page editor** based on CodeMirror 6 over VS Code's text document: Edit, Both, and Preview
  modes, a Source toggle, a formatting toolbar, live preview for Markdown and Material for MkDocs
  constructs, find and replace, the Outline view, and native save, undo, and Auto Save.
- **Properties** view for front matter edits that keep comments, unknown keys, and the body.
- **Insert Link** and link completion with relative `.md` paths and heading anchors that match
  Python-Markdown, in the Lorequill editor and the text editor.
- **Link updates on move**: moving or renaming pages, assets, or directories in VS Code updates
  the relative links to them and in them (setting `lorequill.links.updateOnMove`).
- **Copy Stable Link**: copies an address from the page's id that keeps working when the page
  moves.
- **Check engine** with the rules `relative-links`, `forbidden-text`, `unique-field`,
  `allow-values`, `field-format`, and `reference-field` (for example a required successor of a
  retired page), a language server for diagnostics of saved and unsaved pages, **Check Pages**,
  the `lorequill-checks` CLI with text, JSON, and SARIF 2.1.0 output, and run-level timeouts and
  limits. Links from published pages to drafts are reported.
- **Commit** with the commit check on the staged tree, whole-file staging through the normal Git
  index, verification against hooks that change the commit, and **Check Commit**.
- **Submit for Review**: push without force and one GitHub pull request per branch, on github.com
  or GitHub Enterprise Server, with idempotent retries and no reopening of closed reviews. On the
  base branch, it offers to create a branch for the changes and returns the local base branch to
  the remote state.
- **Lorequill checks Action** for GitHub Actions: a pinned, reproducible bundle that runs no
  repository code, annotates findings, and writes SARIF. **Show Version** compares the editor's
  engine with `checks.engine_version`.
- **MkDocs example hook** that turns stable links into redirects, lists all of them on an index
  page with copy buttons, and takes retired pages out of the navigation with a notice that links
  their successors.
- English and German (Swiss spelling) interface, following the VS Code display language.
- User guide, specification, decisions, privacy notice, release procedure, and acceptance
  traceability.

[Unreleased]: https://github.com/potamico/lorequill/compare/v0.7.0...HEAD
[0.7.0]: https://github.com/potamico/lorequill/compare/v0.6.0...v0.7.0
[0.6.0]: https://github.com/potamico/lorequill/compare/v0.5.1...v0.6.0
[0.5.1]: https://github.com/potamico/lorequill/compare/v0.5.0...v0.5.1
[0.5.0]: https://github.com/potamico/lorequill/compare/v0.4.0...v0.5.0
[0.4.0]: https://github.com/potamico/lorequill/compare/v0.3.1...v0.4.0
[0.3.1]: https://github.com/potamico/lorequill/compare/v0.3.0...v0.3.1
[0.3.0]: https://github.com/potamico/lorequill/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/potamico/lorequill/releases/tag/v0.2.0
