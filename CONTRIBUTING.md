# Contributing to CLA Assistant

Open pull requests against `node24`. Describe the problem, how you tested it and whether the change affects existing signatures, permissions or inputs. Keep the action compatible with the workflows linked in the [README](README.md). [Report security problems privately](SECURITY.md).

## Developer Certificate of Origin (DCO)

This fork retains the upstream requirement to accept the [Developer Certificate of Origin](https://developercertificate.org/) before your first pull request. The CLAs checked by repositories that use this action are separate agreements.

## Test a change

Use the Node.js 24 version in [.nvmrc](.nvmrc). From a clean checkout, run

```sh
npm ci --ignore-scripts
npm run verify
npm audit --audit-level=high
```

Add a regression test for behavior changes. The tests run a standalone copy of the bundled action against a local GitHub API fixture. They use synthetic accounts and a dummy token.

After changing the source or dependencies, run `npm run build` and inspect the changes to `dist/index.js` and `dist/THIRD_PARTY_NOTICES.txt`. Run `npm run verify` again. It checks types, compares an in-memory rebuild with the committed files and runs the tests. Include both generated files when they change. Keep `node_modules` out of Git.

CI also scans TypeScript and the workflows with CodeQL. Pin external actions to a full commit SHA and include the version in a comment. See [maintainer instructions](docs/contributors.md) for dependency updates and releases.
