# Release procedure

A Lorequill release is one version for every package: the extension, the check engine (and with
it the CLI and the GitHub Action), and the libraries they bundle. The engine version that the
extension, the CLI, the Action, and SARIF report is the version of `@lorequill/checks`, so a
single version number tells authors and CI which engine they run (specification §14).

Releases are made from `main` by a maintainer. Nothing is published automatically. The release
VSIX is built by GitHub Actions and carries a build provenance attestation, so anyone can check
that it was built from the tagged commit of this repository (see [Verifying a VSIX](#verifying-a-vsix)).

## Publishing accounts

- **Visual Studio Marketplace.** The publisher `potamico` belongs to the Potamico Microsoft
  account. Releases are published by the workflow `publish.yml` through the Marketplace's
  trusted publishing: the publisher has a policy for the repository `potamico/lorequill`, the
  workflow `publish.yml`, and the environment `marketplace`, so no token is stored. By hand, the
  VSIX can still be uploaded on <https://marketplace.visualstudio.com/manage>. The extension is `potamico.vscode-lorequill` with
  the display name "Lorequill – Structured Knowledge Documentation".
- **Never delete an extension on the Marketplace.** Its name and display name stay reserved after
  deletion and cannot be used again, not even by the same publisher. To withdraw a version,
  publish a newer one, or unpublish the extension instead of removing it.
- **Open VSX.** VS Code forks such as VSCodium and Cursor install from <https://open-vsx.org>.
  Publishing needs a GitHub sign-in, an Eclipse account with the signed publisher agreement, the
  namespace `potamico` (`npx ovsx create-namespace potamico`). Releases are published by
  `publish.yml` through Open VSX trusted publishing: the extension `potamico.vscode-lorequill`
  has a trusted publisher for the repository `potamico/lorequill`, the workflow `publish.yml`,
  and the environment `openvsx`, so no token is stored. Claim the namespace's verification with
  an issue in `EclipseFdn/open-vsx.org`.
- **Versions are final.** Neither the Marketplace nor Open VSX accepts a version a second time.

## Steps

1. **Choose the version.** Semantic versioning; `0.x` until the MVP acceptance (specification §17).
2. **Set the version**, on a branch from a clean `main`:

   ```bash
   npm run set-version -- <version>                    # dated today
   npm run set-version -- <version> --date YYYY-MM-DD  # the day you will push the tag
   ```

   `scripts/set-version.mjs` sets the version of every package and of their dependencies on each
   other, refreshes `package-lock.json` (without downloading or running anything), sets
   `engine_version` in the examples of `docs/user-guide.md` and `docs/reference/ci.md`, and moves
   the entries under `[Unreleased]` in `CHANGELOG.md` into a section for the version with its
   compare link. It refuses a version without changelog entries and changes no file then. Review
   the diff. A unit test fails if the packages do not share one version.

3. **Verify and build** on a clean checkout, as a check before tagging (the release VSIX itself is
   built by the workflow `release.yml` in step 7):

   ```bash
   npm ci
   npm run verify
   npm run test:integration   # or test:integration:headless
   npm run package
   ```

   `npm run verify` rebuilds `action/dist/`; commit it with the version bump. `npm run package`
   writes `dist/vscode-lorequill-<version>.vsix` and verifies it: bundles, localized manifest strings,
   `LICENSE.txt` (Apache-2.0), `NOTICE`, and `dist/THIRD_PARTY_NOTICES.txt` are present; sources,
   tests, source maps, and `node_modules` are not; publisher, name, version, and license match.
   It prints a content digest over all entries. Two builds of the same commit have the same
   digest, even though ZIP timestamps differ; CI checks this. The workflow's VSIX therefore has
   the same content digest as yours, but another SHA-256.

4. **Review third-party licenses.** `dist/THIRD_PARTY_NOTICES.txt` and
   `action/dist/THIRD_PARTY_NOTICES.txt` list every bundled package. Check that each new license
   is compatible with Apache-2.0 (dependency policy in [`development.md`](development.md)); the
   build fails if a bundled package has no license file.

5. **Optionally run the GitHub end-to-end test** (acceptance test 41) against the disposable
   repository, as described in [`development.md`](development.md).

6. **Commit, push, and wait for CI.** The `CI passed` job covers verify, the extension host tests
   on all platforms, the Action on the demo repository with an up-to-date `action/dist/`, the
   reproducible VSIX, and the runtime dependency audit.

7. **Tag the release commit** and push the tag:

   ```bash
   git tag -s v<version> -m "Lorequill <version>"
   git push origin v<version>
   ```

   The signed tag records who released the commit. Pushing it starts the workflow `release.yml`:
   it checks that the commit is on `main` and that the tag matches the extension version, builds
   and verifies the VSIX, attests its build provenance (signed through Sigstore with the job's
   OIDC token, no stored key), and creates a **draft release** with the VSIX. The notes are the
   section of `CHANGELOG.md` for the version, followed by the commit SHA for pinning the Action,
   the content digest, and the command to verify the attestation. If a release for the tag
   already exists, the workflow only attaches the VSIX to it; it never replaces an asset.

8. **Review the draft release.** Compare its content digest with the one from step 3, edit the
   notes if needed, and check the attestation of the attached VSIX:

   ```bash
   gh release download v<version> --repo potamico/lorequill --pattern '*.vsix'
   gh attestation verify vscode-lorequill-<version>.vsix --repo potamico/lorequill
   ```

   `gh` loads the Sigstore trust roots from `tuf-repo-cdn.sigstore.dev` and
   `tuf-repo.github.com`. Behind a proxy that blocks them, it fails with _no valid Sigstore
   verifiers could be initialized_; allow both hosts, or verify on another machine. `publish.yml`
   verifies the attestation again on GitHub.

9. **Publish the extension.** Publishing the GitHub release starts the workflow `publish.yml`
   (drafts and pre-releases do not). It downloads the VSIX from the release, checks it against
   the digest GitHub recorded for the asset, the extension and version in its manifest, and its
   attestation (built by `release.yml` from the tag, on a runner of GitHub), and then waits in the environments `marketplace` and `openvsx` until a maintainer approves the
   deployments under _Actions → Publish → Review deployments_; both can be approved together.
   Decline a deployment for a release that should not go to that registry. A version that is
   already published is skipped, so the workflow, or one of its jobs, can be started again by
   hand (_Run workflow_ from `main`, with the release tag as input), for example after a failure.

   Releases up to 0.4.0 have no attestation, so `publish.yml` refuses them.

   If the workflow cannot publish, upload the same VSIX by hand: on the Marketplace's publisher
   page, and with `npx ovsx publish vscode-lorequill-<version>.vsix` and an Open VSX token. Publish
   the exact VSIX of the release, never a rebuilt one.

## Verifying a VSIX

Every VSIX attached to a release after 0.4.0 has a build provenance attestation. With the
[GitHub CLI](https://cli.github.com/), check that it was built by `release.yml` from a tag of this
repository and not changed since:

```bash
gh attestation verify vscode-lorequill-<version>.vsix --repo potamico/lorequill \
  --signer-workflow potamico/lorequill/.github/workflows/release.yml
```

The Marketplace and Open VSX do not show attestations; they receive the same VSIX.

## Using a release in CI

Target repositories pin the Action to the full commit SHA of the release tag, never to the tag or
a branch, and declare the same engine version in their profile:

```yaml
- uses: potamico/lorequill/action@<COMMIT_SHA> # Lorequill v<version>
```

```yaml
checks:
  engine_version: <version>
```

The SHA comes from `git ls-remote https://github.com/potamico/lorequill refs/tags/v<version>`. The
Pages view in the editor shows a notice when its engine differs from `checks.engine_version`.
Details are in [CI with GitHub Actions](reference/ci.md).

## Security fixes

Security and compatibility updates follow the same steps with a patch version. Announce the
fixed version and, for the Action, the new commit SHA, in the GitHub release and the security
advisory. Reporting is described in [`SECURITY.md`](https://github.com/potamico/lorequill/blob/main/SECURITY.md).
