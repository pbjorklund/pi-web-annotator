# Release-toolchain security fixes

Version 2.0.3 repaired the development dependency graph used to test and publish the package; 2.0.4 adds the subsequent Undici security patches. None of these libraries is bundled into the Pi npm package or Firefox ZIP. Run the full audit without filters; a clean audit alone does not certify a local backport.

## Fixed registry dependencies

- `undici` stays on its consumers' existing major versions, now 7.30.2 and 8.12.4. These retain the earlier EventSource, integrity, content-encoding, redirect-cache, TLS and WebSocket fixes and address the subsequent ASCII-whitespace integrity, redirect credential, cache alias/revalidation and replay-error advisories. Offline regressions exercise the resolved public APIs and the actual modular SDK dispatcher with synthetic loopback traffic. Neither the npm overrides nor these tests repair Node-embedded fetch, prebundled SDK CLI code or installed hosts.
- `fast-uri` moves from the existing 3.1.8 override to 3.1.9, fixing the URI normalization and scheme/host confusion advisories without a major-version change.
- `minimatch` is overridden to 11.0.8. It retains the earlier [bounded expansion fix](https://github.com/advisories/GHSA-g3hv-75wg-m249) and addresses the [wildcard compile](https://github.com/advisories/GHSA-cf2h-pxjq-68xw), [literal escaping](https://github.com/advisories/GHSA-c859-jr93-m5j4), and [cache retention](https://github.com/advisories/GHSA-hqmv-qgp3-jx75) advisories.
- `cross-spawn` 7 stays on that major at 7.1.0, which fixes the [Windows batch-file injection advisory](https://github.com/advisories/GHSA-ghv9-86vm-4v8m). `ws` 8 stays on that major at 8.23.0, which fixes the [automatic pong queue advisory](https://github.com/advisories/GHSA-37g9-w4hg-h9qr). Neither dependency is bundled in the Firefox or Pi package.
- `multimatch` is overridden from 6.0.0 to 7.0.0 because the old consumer imports minimatch's removed default export. Version 7 uses the named API. The overrides retain the matching methods used by ESLint, its configuration helpers, typescript-eslint, and web-ext. Regression tests exercise their resolved copies, expansion limits, dotfiles, basename matching, and positive/negative multimatch filters. Full lint and Firefox package checks test the actual consumers.

Do not replace these overrides with `npm audit fix --force`: its proposed ESLint/web-ext downgrades do not preserve this toolchain.

## Local deepmerge backport

The registry's latest deepmerge release remains 4.3.1. [GHSA-gcqx-w48m-w2h4](https://github.com/advisories/GHSA-gcqx-w48m-w2h4) has no published fixed version. The upstream maintainer disputes the advisory; our regression reproduces the reported returned-object prototype poisoning without asserting global `Object.prototype` pollution.

The local build, `deepmerge@4.3.1-pi.1`, applies the `getKeys` filter from [PR 286](https://github.com/TehShrike/deepmerge/pull/286), pinned to unmerged contributor commit `9add7d91abb595703679faf7b7942bbe7f87642b`. It omits the string `__proto__` before reading or copying keys from either input. This prevents invoking the destination's prototype setter while retaining legitimate own `constructor`, `prototype`, and symbol keys. The same filter is applied to the readable CommonJS and UMD distributions consumed by the toolchain.

Provenance:

- Pristine source: <https://registry.npmjs.org/deepmerge/-/deepmerge-4.3.1.tgz>, retained as `vendor/deepmerge-4.3.1.upstream.tgz`.
- Registry integrity: `sha512-3sUqbMEc77XqpdNO7FRyRog+eW3ph+GYCbj+rK+uYyRMuwsVy0rMiVtPn+QJlKFvWP/1PYpapqYn0Me2knFn+A==`.
- Registry signing key ID: `SHA256:jl3bwswu80PjjokCgh0o2w5c2U4LhQAE57gj9cz1kzA`. The key is now expired; it verifies the archive signature published with the 2023 release, not a new signature on our patch.
- Patched `index.js` SHA-256: `e51f441b914e5d78625f6dcb2c3c75a57daf1c221493d12808e3f0ebae14843c`, matching the pinned PR source.

The checker verifies the pristine archive's signature and integrity, applies the exact patch once to each implementation, and compares all eight selected source/license/type/documentation files. Only the package version and `piSecurityPatch` provenance metadata change beyond that patch. The upstream editor cache and build configuration are excluded. GNU tar reproduces the custom archive with fixed ordering, timestamps, ownership and modes. The installed copy resolved by addons-linter must match the verified tree. Tests also prove that removing the fix while retaining the custom version is rejected.

This is a local backport, not an official upstream release or upstream-certified patch. npm's advisory matching does not certify its custom prerelease version. `npm audit signatures` covers registry dependencies, not this local tarball; the signed baseline, pinned source hash, reproducible build, installed-source comparison and exploit regressions provide separate evidence. The existing node-forge backport has the same coverage distinction; see [SECURITY-BACKPORT.md](SECURITY-BACKPORT.md).

## Verify

```bash
node scripts/verify-deepmerge.mjs --rebuild
npm ci --ignore-scripts
node scripts/verify-deepmerge.mjs --check
node --import tsx --test test/dependency-security.test.mts
npm run package
npm audit
npm audit signatures
npm pack --dry-run
```

Before release, independently review the dependency overrides, patch, provenance and test coverage. Remove the local deepmerge override only when a supported fixed upstream version passes the same exploit, compatibility, audit and signature checks.
