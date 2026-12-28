# Maintaining CLA Assistant

## Review updates

Dependabot checks npm packages and GitHub Actions weekly. Routine updates have a seven-day cooldown. Review major updates separately and keep the Node runtime, [.nvmrc](../.nvmrc) and Node types aligned. Check for new Node 24 patch releases when reviewing updates.

For a dependency PR, review the lockfile and any new runtime code. If the bundle check reports drift, follow [the build instructions](../CONTRIBUTING.md#test-a-change) and commit the regenerated distribution to the PR before merging. Review changes in the generated files, including licenses. Investigate an unexplained difference before accepting it.

CodeQL scans the TypeScript, tests, build script and workflows. It excludes only the generated `dist/index.js`, which also contains third-party code such as Undici's WebSocket implementation. CI verifies the bundle against the source and lockfile, runs it in isolation and audits the dependency tree. An audit checks published advisories. Review the dependency changes themselves before merging.

## Publish an approved release

1. Confirm the release is authorized. Select the reviewed commit on `node24`. Check the **Node 24 tests and bundle** job and both CodeQL analyses on that exact commit after merge. From a clean checkout of the same SHA, repeat the [local checks](../CONTRIBUTING.md#test-a-change).
2. Choose a new version tag starting with `v`. Only repository administrators can create version tags. Check the target SHA before creating the tag. Repository rules block moving and deleting these tags.
3. Confirm the verification workflow passes on the tag. Prepare the release as a draft, identify the exact commit and document behavior or permission changes. Check any assets before publishing. GitHub locks the tag and assets when the immutable release is published.
4. Propose the reviewed SHA in separate PRs to the [calling repositories](../README.md#using-the-action). Keep their agreement URLs, statements and ledger paths intact for an action-only update. Verify each repository's CLA check before merging.

If an update fails, restore the previous reviewed SHA in the affected workflows through a PR. Publish a correction under a fresh version after review.
