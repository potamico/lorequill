# User guide

Lorequill turns a Git clone of a Markdown documentation repository into a writing environment in
VS Code. You browse and edit pages, check them, commit them on your branch, and submit the branch
for review as a GitHub pull request. The repository stays the only source of truth: Lorequill only
uses normal files, the normal Git index, and normal commits.

Interface texts follow the VS Code display language (English or German, Swiss spelling). This
guide uses the English names.

## Getting started

1. Install VS Code 1.110 or newer, Git, and the Lorequill extension.
2. Clone the documentation repository and open its folder (or a multi-root workspace) in VS Code.
3. Trust the workspace when VS Code asks. In an untrusted workspace, Lorequill reads no files and
   only explains what it needs.
4. Open the Lorequill view in the activity bar. It shows **Pages**, **Properties**
   , and **Outline**. You can move these views, for example into
   the secondary side bar.

The walkthrough **Get Started with Lorequill** on VS Code's Welcome page (**Help > Welcome**) leads
through the first steps: open the repository, create a profile, edit and check a page, commit, and
submit for review. Each step has a button for its command and a link to this guide.

Lorequill becomes active in folders that contain `.lorequill/config.yaml`, the repository profile.
If the profile is invalid, the Pages view says why, and selecting the message opens the profile at
the problem.

### Without a profile

The editor also works on any Markdown file. Right-click a `.md` file in the Explorer and choose
**Open in Lorequill Editor**, or run the command of the same name. You get the editor with live
preview and the table grid, **Outline**, **Properties** for the front matter, and link completion
for the Markdown files of the folder. Pages, checks, **Commit**, and **Submit for Review** need a
profile; VS Code's own Git features stay available. Links are not updated when you move files; for
that, VS Code has the setting `markdown.updateLinksOnFileMove.enabled`.

To add a profile, choose **Create a profile…** in the Pages view or run **Lorequill: Create
Profile**. Lorequill asks for the directory with the pages, proposing `docs` if it exists, and
writes a minimal `.lorequill/config.yaml`. The Pages view then lists the pages, and open editors
switch to the full feature set.

## The repository profile

The profile is maintained by the repository's maintainers. It declares where the pages are, which
checks run, and optionally page collections with their fields:

```yaml
version: 1
locale: de-CH # language of content that Lorequill writes, such as commit messages

content:
  root: docs
  include: ["**/*.md"]
  exclude: ["archive/**"] # neither checked nor shown under Pages
  drafts: ["drafts/**"] # checked, but not published

review:
  base_branch: main

site: # optional: the published site, for stable links
  url: https://docs.example.org/
  stable_links: { field: id, path: "id/{value}/" }

checks:
  engine_version: 0.7.0 # the engine that CI runs, optional
  rules:
    - { id: links, rule: relative-links, slugify: unicode }
    - { id: no-wikilinks, rule: forbidden-text, text: "[[" }
```

The built-in rules are `relative-links`, `image-alt-text`, `forbidden-text`, `unique-field`,
`allow-values`, `field-format`, and `reference-field`. Profiles are data only. They cannot contain commands, scripts, or regular
expressions. The schema and every option are described in the
[profile reference](reference/profile.md). With the
[YAML extension](https://marketplace.visualstudio.com/items?itemName=redhat.vscode-yaml) installed,
VS Code completes keys and values in `.lorequill/config.yaml` and marks mistakes while you type.

## Pages

The **Pages** view lists the pages of the content root, by title from the front matter, the first
heading, or the file name. **Filter Pages...** narrows the list by title, file name, or alias.
Selecting a page opens it in the Lorequill editor.

**New Page**, the plus action of a folder or directory, creates a page in exactly
that directory. You enter a title and confirm the proposed file name, for example `Metadaten
Schema` becomes `metadata-schema.md`. A matching collection supplies its template and defaults.
Existing files are never overwritten.

To delete, rename, or move a page, use VS Code's Explorer as usual. When you move or rename a page,
an image, or a whole directory below the content root, Lorequill updates the relative links that
point to it and the moved page's own links, and saves the changed pages; pages with unsaved changes
are updated but stay unsaved. The setting `lorequill.links.updateOnMove` turns this off. Moves made
outside VS Code, for example with `git mv`, are not seen; the `relative-links` check reports the
links they break.

### Stable links

A page's URL on the published site changes when the page moves. If the profile defines stable
links, **Copy Stable Link** in the context menu of a page in the Pages
view, or in the command palette for the open page, copies an address that keeps working, for
example `https://docs.example.org/id/BOK-2/`. Use it wherever links come from outside the
documentation, such as tickets, mail, or other sites; inside the documentation, keep using relative
links. The site build turns these addresses into redirects with the MkDocs hook described in
[examples/mkdocs](examples/mkdocs/README.md); it also lists them all at `https://docs.example.org/id/`.

### Drafts

Work on a page that is meant to be published belongs on a branch: it stays off the site until the
pull request is merged, every check applies, and **Submit for review** offers a new branch when
you start on the base branch.

Pages that are parked for longer, such as ideas or half-finished terms, are better kept on the
base branch in a directory of their own, for example `drafts/`, than on long-lived branches,
which drift from the base branch and hide from others which ids are already taken. Declare that
directory as drafts in the profile, and leave it out of the published site with the same pattern.
With MkDocs 1.6 or later:

```yaml
# .lorequill/config.yaml
content:
  root: docs
  include: ["**/*.md"]
  drafts: ["drafts/**"]
```

```yaml
# mkdocs.yml
draft_docs: |
  drafts/
```

Drafts stay pages: Lorequill checks them, so their ids count as taken, and **Pages** marks them as
**Draft**. A link from a published page to a draft would be broken on the site, so
the `relative-links` check reports it; drafts may link to each other and to published pages.
`mkdocs serve` shows drafts, marked as such, and `mkdocs build` leaves them out. Use
`content.exclude` only for files that should not be checked at all, such as an archive, and leave
them out of the site with `exclude_docs`.

### Pages missing from the navigation

Lorequill does not read `mkdocs.yml`: **New Page** does not add the page to the site's `nav`, and
the checks do not report a page that is missing from it. Without `nav`, MkDocs puts every page in
the navigation by itself. With `nav`, a page that is not listed is still built, but nobody finds
it in the menu. MkDocs 1.5 or later reports such pages, and the CI build can fail on them:

```yaml
# mkdocs.yml
validation:
  nav:
    omitted_files: warn # a page that is not in nav
    not_found: warn # an entry of nav without a page
not_in_nav: |
  /tags.md
```

Build the site with `mkdocs build --strict` in CI, so a warning fails the build. List pages that
belong to the site but not to the menu, such as a tag index, in `not_in_nav`; files in
`exclude_docs` are never reported.

### Retiring pages

An id identifies one page for good. The `unique-field` check only sees pages that exist, so a
deleted page frees its id, and a later page could take it. Its stable link would then lead to a
different page, and old links in tickets and mail would silently point at the wrong thing.

So do not delete a page that has an id. Mark it as retired instead, and name its successor if
there is one:

```yaml
---
title: Process map
id: BOK-4
lifecycle: Retired
replaced_by: BOK-2
---
```

Shorten the content to what still helps, such as why the page is retired. The page stays
checked, so its id stays taken; its stable link and the links to it keep working. With the MkDocs
hook from [examples/mkdocs](examples/mkdocs/README.md#retired-pages), retired pages leave the
site's navigation but stay in its search, and get a notice with links to their successors.
`lifecycle` and `replaced_by` are fields of your collection, as in the demo profile. The
`reference-field` check makes the successor required and verifies that it exists:

```yaml
checks:
  rules:
    - id: successors
      rule: reference-field
      when: { field: lifecycle, in: [Retired] }
      field: replaced_by # a single id, or a list when a page was split
      target: id # must be the id of another page
      required: true # leave out to allow retired pages without a successor
```

If the content really has to go, leave a placeholder with the same id in a drafts directory, for
example `removed/` declared in `content.drafts`. It keeps the id taken and makes the
`relative-links` check report every remaining link to it. The stable link then no longer works.

## Editing

The Lorequill editor is a Markdown editor for pages in the content scope. Other Markdown files,
such as a README, keep VS Code's text editor. The editor-title action switches a page between both
editors (**Open in Lorequill Editor** / **Open as Text**).

- **Modes.** **Edit** shows formatted Markdown while you type. **Both**
  shows the same editor beside a rendered preview that scrolls with the text.
  **Preview** shows only the preview. **Source** shows the plain
  Markdown with its front matter, in Edit and in Both.
  Switching never changes the page.
- **Formatting.** The toolbar and the usual shortcuts format the selection: bold, italic, headings,
  lists, tasks, quotes, code, tables, and links. Enter continues a list, Tab and Shift+Tab indent
  list items, and brackets and backticks close automatically.
- **Admonitions and tabs.** The toolbar button **Insert admonition or tabs**, also in the command
  palette, inserts a Material for MkDocs admonition (note, tip, info, warning, danger, or example),
  a collapsible block, or two content tabs, with the right indentation. Selected lines become the
  content; without a selection, a placeholder text is selected so you can type over it. To give
  an admonition a title, add it in quotes after the type: `!!! tip "Before you start"`.
- **Tables** are edited as a grid. Click a cell and type; the cell shows its Markdown, such as
  `**bold**`, while you edit it. Tab and Shift+Tab move between cells, Tab in the last cell adds a
  row, Enter adds a row below, and Enter in an empty last row ends the table. The arrow keys move
  between cells, and Escape returns to the text. A `|` you type is saved as `\|`, and the
  Markdown of the table stays aligned. Right-click a cell for the table tools: insert, delete, or
  move rows and columns, align a column left, center, or right, align the table, or delete it. The
  same tools are in the menu of the table button in the toolbar and in the command palette under
  _Lorequill Table_.
- **Find and replace** search the whole page. Replace All is one undo step.
- **Spell checking.** Lorequill has no spell checker of its own, but the editor shows the problems
  that other extensions report for the page, so a spell checker such as
  [Code Spell Checker](https://marketplace.visualstudio.com/items?itemName=streetsidesoftware.code-spell-checker)
  works in it. English is included. For German, also install _German - Code Spell Checker_ and set
  `cSpell.language` to `en,de`, or install _Swiss German - Code Spell Checker_ and set it to
  `en,de-CH`. These dictionaries can need a newer VS Code version than Lorequill. Unknown words are
  underlined in the text, also in admonitions and content tabs, and are listed in the
  **Problems** view. In **Edit**, words in a table grid or in the hidden front matter are not
  underlined; **Source** shows them. Suggestions and **Add to dictionary** are not offered in the
  Lorequill editor: choose **Open as Text**, then press `Ctrl+.` on the word.
- **Save, undo, redo** are VS Code's own. `Ctrl+S`, Auto Save, and hot exit work as for any file.
  Saving never commits, checks, pushes, or switches branches.
- **Links.** **Insert Link** lets you choose a page and optionally a heading,
  and writes a relative `.md` link. While you type a link destination, completion offers pages and,
  after `#`, headings. Type part of the path, the title, or an alias: `](architecture` finds the
  page "Architecture principles" wherever it lies. The same completion works in the text editor.
  There, VS Code's own Markdown path completion may add plain path suggestions; turn it off with
  the setting `markdown.suggest.paths.enabled` if you like. Ctrl+click on a link opens the linked
  page at its heading.
- **Images.** Paste a screenshot, or drop image files into the editor; VS Code needs Shift held
  while you drop. Lorequill stores each image next to the page, named after it: `setup.md` gets
  `setup-1.png`, then `setup-2.png`, and an existing file is never replaced. To keep images in one
  directory instead, set `content.images` in the profile, for example `images: assets`. The image
  link is inserted with its alt text selected: type a short description of the image for readers
  who cannot see it. An image dropped from VS Code's Explorer that already lies in the content
  root is linked where it is; one from outside is copied. PNG, JPEG, GIF, and WebP images up to
  20 MB are supported. Undo removes the link; the stored file stays, so delete it if you no longer
  need it. In **Edit**, an image is shown below the line of its Markdown, which is set smaller
  until you click it or the image. Like the preview, the editor shows only images from the
  content root and never loads images from the internet; an image that cannot be loaded shows
  its alt text. The `image-alt-text` check reports images without an alt text, such as a pasted
  screenshot that you did not describe yet. A purely decorative image is marked with an attribute
  list right after it, `![](divider.png){ role="presentation" }`; MkDocs needs the `attr_list`
  extension for it.

Material for MkDocs syntax (admonitions, collapsible blocks, content tabs, attribute lists,
snippets) is kept exactly as written. The preview approximates it and never runs scripts, shows
raw HTML, or loads remote content.

## Properties

The **Properties** view edits the front matter of the active page. With a matching collection, it
shows that collection's fields with their labels and widgets, and marks missing required fields.
A missing required field is only a hint: it blocks nothing unless a check rule requires the
field. Otherwise all keys are shown. Changes touch only the edited field, keep comments, unknown
fields, and the body, and are undoable like any edit. Front matter that cannot be read safely is
shown read-only.

## Checks

Checks run in the background on saved and unsaved pages, and their findings appear in the
**Problems** view and in the editor. **Check Pages** runs a complete check of
the editing state and reports the result. A check that times out or hits a limit is reported as
incomplete, never as passed.

## Commit

**Commit** is in the Source Control title bar and in the editor toolbar.

1. Choose the files to commit. Files that are already staged are preselected and marked. Clearing a
   file unstages it, and selecting one stages it, always the whole file. Files outside the content
   root are marked as not checked, and including pre-staged ones needs your confirmation.
2. Lorequill runs the **commit check** on exactly the staged state, not on unsaved or unstaged
   changes. Findings block the commit (but never Save). **Show Commit Check Findings** lists them.
3. Edit the proposed message and confirm. Lorequill makes an ordinary `git commit` on the current
   branch with your Git identity, signing, and hooks.

Unstaged changes stay untouched. If a Git hook changes what is committed, the commit is marked
**Commit not verified** in the status bar, and Submit is blocked
until **Check Commit** passes or a later commit is checked. History is never
rewritten. Details are in [Commit, submit, and Git hooks](git-workflow.md).

## Submit for review

**Submit for Review** shows the destination, the base branch, and
every commit of your branch, then pushes the branch and creates a GitHub pull request, or updates
the open one. The first time, VS Code asks you to sign in to GitHub. Lorequill never force-pushes
or rebases. If the remote branch has commits you do not have, it stops and explains. A
merged or closed pull request is never reopened; continue on a new branch. If you are on the base
branch, for example `main`, Lorequill offers to create a branch for your changes, with a suggested
name, and submits from there; your commits and uncommitted changes move along, and your local
base branch returns to the state on GitHub, so it stays clean for the next change. Submitting from a
detached HEAD is not possible. After submitting, the status bar links to the pull request.

## Get latest changes

**Get Latest Changes** (in the Source Control title bar's **...** menu and the command palette)
brings your copy up to date with the remote before you start. It fetches the remote and moves the
base branch (`review.base_branch`, or the remote's default branch) forward to the remote's state.
On another branch, the base branch is updated without switching to it, and your branch gets what
others pushed to it, for example suggestions accepted on the host.

Nothing is merged, rebased, or reset: a branch is only moved forward, and a branch with commits
that are not on the remote stays as it is, with an explanation. Uncommitted changes stay; if Git
would have to overwrite them, nothing changes and Lorequill asks you to commit them first. If the
changes of your branch are already on the base branch, Lorequill offers **Clean Up**, and the
status bar shows **Merged: clean up** until you do, or until the branch gets new commits.

## Clean up after the merge

When your pull request is merged, **Clean Up After Merge** switches to the base branch, brings it up
to date, and deletes your local branch, so the next change starts from a clean state. Uncommitted
changes move along. Lorequill deletes the branch only after asking you, and only when Git proves
that every change of the branch is on the remote base branch, also after a squash or rebase merge.
If the base branch changed the same lines again since, or the branch has commits that were not
merged, nothing is changed; delete such a branch in Source Control yourself if you no longer need
it. The branch on the remote is never touched.

Both commands work with any Git remote, such as GitHub, GitLab, Gitea, or a plain SSH server, and
never sign in to a host. They use the remote of the branch's upstream, otherwise `origin`. Without
`review.base_branch`, the base branch is the remote's default branch as `git clone` records it; if
Lorequill cannot tell it, it asks you to set `review.base_branch`.

## CI

The [Lorequill checks Action](reference/ci.md) runs the same check engine in GitHub Actions.
When `checks.engine_version` in the profile differs from the engine of your editor, the Pages
view shows a notice, and **Show Version** lists both versions. Findings can
then differ between editor and CI.

## Known differences from the published site

- **Heading anchors** follow Python-Markdown: `slugify: ascii` like MkDocs' default `toc`, and
  `slugify: unicode` like `pymdownx.slugs` in lower case. A site with a custom `slugify` or other
  extensions can produce different anchors. The site build (`mkdocs build --strict`) stays
  authoritative. Details are in the [checks reference](reference/checks.md#heading-anchors).
- **Anchors and file names differ:** with `ascii`, `Identität` is the anchor `identitat` but the
  file name `identitaet.md`.
- **Snippets** (`--8<--`) are not followed, and raw HTML links are not checked as links.
- **The preview** is an approximation: it renders Material containers and tabs as boxes, shows raw
  HTML as text, and loads images only from inside the content root.

## Troubleshooting

- **No pages, or a message in the Pages view:** check the profile, content root, and include
  patterns, then use **Refresh Pages**.
- **Commit is not offered or fails:** Lorequill needs a branch (not a detached HEAD) and no merge
  conflicts. Hook output is shown when a hook rejects a commit.
- **Submit stops:** the message names the reason, for example a diverged remote branch, missing
  push access, or a pull request that was merged.
- **Logs:** the _Lorequill_ output channel shows operational events without page content.

Privacy: see the [privacy notice](privacy.md).
