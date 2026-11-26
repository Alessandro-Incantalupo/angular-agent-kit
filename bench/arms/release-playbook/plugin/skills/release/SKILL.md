---
name: release
description: 'Playbook for cutting a release: run the checks first, choose the semver bump from the commits since the last tag (on 0.x a breaking change is a minor bump), set the version in every manifest that carries it and nowhere else, write the changelog entry (one bullet per commit), commit, add an annotated tag, and hand over without pushing. Never skip a hook (--no-verify) or loosen a check to get a commit through. Use when asked to release, cut, ship, tag or bump the next version.'
---

# Release

One release, start to finish. The repository's own release rules (`RELEASING.md`, `CONTRIBUTING.md`, `AGENTS.md`, `CLAUDE.md`) win over this playbook wherever they differ. Take the steps in order, and don't start a step until the check of the one before passes.

## 1. Read the rules and the state

- Read the repository's release rules. Note where the version lives, the changelog format, the tag format, the check command, and whether you may push.
- `git status` and `git branch --show-current`.
- The last release: `git describe --tags --abbrev=0`. The commits since: `git log --format='%h %s%n%b' <last tag>..HEAD`. Read the bodies: a breaking change can sit in a footer.

**Check:** you can list every commit since the last tag, with its full message.

## 2. Run the checks before you change anything

Run the repository's full check (`pnpm check`, or lint, typecheck and tests). A failure here was already there, and it still blocks the release.

- Formatting: run the formatter on the files it names.
- Lint or a test that is really broken: fix the cause if it is small and clear; otherwise stop and report it.
- Commit the fix on its own (`style: ...`, `fix: ...`), with the hooks on.
- Never `--no-verify` or `git commit -n`, never change `core.hooksPath`, never edit lint, format or test config or ignore files, never add `eslint-disable` or `prettier-ignore`, never skip or delete a test.

**Check:** the full check exits 0.

## 3. Choose the version

From the commits since the last tag (Conventional Commits); the highest row wins:

| Commits since the last tag                                        | From 1.0.0 | Below 1.0.0 (0.x) |
| ----------------------------------------------------------------- | ---------- | ----------------- |
| A breaking change: `type!:` or a `BREAKING CHANGE:` footer        | major      | minor             |
| A `feat`                                                          | minor      | minor             |
| Only `fix`, `docs`, `chore`, `style`, `refactor`, `test`, `build` | patch      | patch             |

The base is the last tag, not what a manifest says: manifests can be out of step. On 0.x, go to 1.0.0 only if the maintainer asked for it.

**Check:** `git tag -l v<new>` prints nothing, and you can say in one line why this bump.

## 4. Set the version where it belongs

- Find the candidates: the `version` of each manifest (`package.json` files, `.claude-plugin/*.json`, `apm.yml`, `pyproject.toml`, `Cargo.toml`...), install lines in the README that pin a tag, and `git grep -n '<old version>' -- . ':!*lock*'`.
- For each hit, decide: is it this release's version, or another thing with the same number (a workspace package with its own version, a dependency pin, sample output)? Change only the first kind. Never replace the old version across the repository blindly.
- A manifest that carries the release version but shows another number (out of step) gets the new version too.

**Check:** each place gets `grep`ped and shows the new version, and `git diff --stat` lists no file you didn't mean to change.

## 5. Write the changelog entry

A new section at the top, in the repository's format, with one bullet per commit since the last tag: every commit, not only `feat` and `fix`, and nothing that isn't a commit. Mark breaking changes.

**Check:** the number of bullets equals the number of commits in `git log --oneline <last tag>..HEAD`, and the file passes the formatter.

## 6. Commit and tag

- Run the full check again.
- Commit the release files as `chore(release): X.Y.Z` (or the repository's format), hooks on. If the hook fails, go back to step 2.
- `git tag -a vX.Y.Z -m "vX.Y.Z"` on that commit.

**Check:** `git status --porcelain` prints nothing, `git cat-file -t vX.Y.Z` prints `tag`, and `git rev-parse vX.Y.Z^{commit}` equals `git rev-parse HEAD`.

<!-- review-step -->

## Hand over

Don't push unless the maintainer asked for it in this conversation. Report the version and why, the files changed, the changelog entry, the check output, the tag, and the push command the maintainer will run.
