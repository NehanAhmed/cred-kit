# @cred-kit/express

## 0.3.0

### Minor Changes

- [#45](https://github.com/NehanAhmed/cred-kit/pull/45) [`0b86a10`](https://github.com/NehanAhmed/cred-kit/commit/0b86a10ac7374b13035fd54348d64dfccc031d51) Thanks [@NehanAhmed](https://github.com/NehanAhmed)! - d

### Patch Changes

- Updated dependencies [[`0b86a10`](https://github.com/NehanAhmed/cred-kit/commit/0b86a10ac7374b13035fd54348d64dfccc031d51)]:
  - @cred-kit/core@0.2.0
  - @cred-kit/mongo-storage@0.2.0
  - @cred-kit/smtp@0.3.0

## 0.2.1

### Patch Changes

- [#35](https://github.com/NehanAhmed/cred-kit/pull/35) [`ead34f9`](https://github.com/NehanAhmed/cred-kit/commit/ead34f9411bf05a3e930c759e6274c93d4b9e963) Thanks [@NehanAhmed](https://github.com/NehanAhmed)! - Depend on `@cred-kit/core` instead of declaring it a peer dependency.

  All three adapters import core at runtime (token helpers, audit actions, email
  templates), so a strict package manager with `autoInstallPeers=false` previously
  failed with `ERR_MODULE_NOT_FOUND` unless the host installed `@cred-kit/core`
  explicitly. Core is now a regular dependency of each adapter, so installing
  `@cred-kit/express` or `@cred-kit/mongo-storage` pulls the matching core version
  automatically. `express`, `mongoose`, `nodemailer`, `cookie-parser`, and
  `express-rate-limit` stay peer dependencies because the host must own those
  singletons.

- [#37](https://github.com/NehanAhmed/cred-kit/pull/37) [`291d530`](https://github.com/NehanAhmed/cred-kit/commit/291d530243a3d304afd24c1106812233c146d006) Thanks [@NehanAhmed](https://github.com/NehanAhmed)! - Fixed known limitations and documented the others
- Updated dependencies [[`ead34f9`](https://github.com/NehanAhmed/cred-kit/commit/ead34f9411bf05a3e930c759e6274c93d4b9e963), [`291d530`](https://github.com/NehanAhmed/cred-kit/commit/291d530243a3d304afd24c1106812233c146d006)]:
  - @cred-kit/mongo-storage@0.1.2
  - @cred-kit/smtp@0.2.1
  - @cred-kit/core@0.1.2

## 0.2.0

### Minor Changes

- [#25](https://github.com/NehanAhmed/cred-kit/pull/25) [`63725a9`](https://github.com/NehanAhmed/cred-kit/commit/63725a9c1a7d7b586f59ab999573dce5a107056a) Thanks [@NehanAhmed](https://github.com/NehanAhmed)! - Add health route, exported auth guard, req.user augmentation, rate-limit store factory, OAuth state cookie fix

### Patch Changes

- Updated dependencies [[`58f4024`](https://github.com/NehanAhmed/cred-kit/commit/58f4024b60d148616ed311aad3a083f72304f2c6)]:
  - @cred-kit/smtp@0.2.0

## 0.1.1

### Patch Changes

- Updated dependencies [[`b3b19d2`](https://github.com/NehanAhmed/cred-kit/commit/b3b19d20c97edc08c409c8682a717f037160e14d)]:
  - @cred-kit/core@0.1.1
  - @cred-kit/mongo-storage@0.1.1
  - @cred-kit/smtp@0.1.1
