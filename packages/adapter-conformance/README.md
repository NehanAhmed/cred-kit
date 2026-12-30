# @cred-kit/adapter-conformance

Reusable conformance checks for custom storage adapters that implement
`@cred-kit/core`'s `UserDatabaseAdapter` and `RefreshTokenDatabaseAdapter`
contracts.

cred-kit's refresh-token rotation and reuse detection depend on storage
semantics that TypeScript cannot verify:

- `findOneAndUpdate` must be a true atomic compare-and-set (`condition` matching
  and update happen as one operation);
- `$gt`, `$gte`, `$lt`, `$lte`, and `$ne` must be honoured in user query
  conditions;
- native duplicate-key errors must be translated to core's
  `DuplicateKeyError` for `username`, `email`, `token`, and `lookupId`;
- `deleteMany` must reject empty (or all-`undefined`) filters without deleting
  data unless `allowEmptyFilter: true` is passed;
- empty `findOne`/`findOneAndUpdate` filters must fail closed unless
  `allowEmptyFilter: true` is passed;
- sensitive user fields (`password`, verification/reset tokens) and refresh-token
  hashes must be omitted by default and returned only with
  `includeSensitive: true`;
- concurrent claims of the same refresh token (`consumed: false`) must have
  exactly one winner.

This package turns those requirements into executable tests. Adapters that
pass it can rely on core's documented security guarantees.

## Usage

Run the whole suite inside a single test:

```ts
import { assertAdapterConformance } from '@cred-kit/adapter-conformance';
import { describe, it } from 'vitest';

describe('my storage adapter', () => {
  it('satisfies the cred-kit adapter contract', async () => {
    await assertAdapterConformance(
      { user: userAdapter, refreshToken: refreshTokenAdapter },
      {
        user: { reset: clearUsers },
        refreshToken: { reset: clearRefreshTokens }
      }
    );
  });
});
```

Each failure throws `AdapterConformanceError` with:

- `adapter`: `'user'` or `'refreshToken'`;
- `check`: the name of the failing check;
- `cause`: the underlying assertion failure.

Pass only one adapter when checking it in isolation:

```ts
await assertUserAdapterConformance(userAdapter, { reset: clearUsers });
await assertRefreshTokenAdapterConformance(refreshTokenAdapter, {
  reset: clearRefreshTokens
});
```

Or run checks as individual test cases:

```ts
import { createUserAdapterConformanceChecks } from '@cred-kit/adapter-conformance';

for (const check of createUserAdapterConformanceChecks(userAdapter, {
  reset: clearUsers
})) {
  it(check.name, async () => {
    await check.run();
  });
}
```

## Options

### User adapter

- `reset?: () => void | Promise<void>` — called before every check and once
  after the suite finishes. Clear the user collection here.
- `createUser?: (uniqueId, overrides?) => CreateUserInput` — build the record
  passed to `create`. The default generates `username`, `email`, and `password`.
  Hosts with additional required columns or schema validators can supply their
  own factory; it must apply `overrides` on top of its defaults.

### Refresh-token adapter

- `reset?: () => void | Promise<void>` — called before every check and once
  after the suite finishes. Clear the refresh-token collection here.
- `createUserId?: () => string` — user reference for generated tokens. Each call
  must return a distinct id accepted by the backend. The default returns a
  random 24-character hex string (a valid MongoDB ObjectId).
- `createToken?: (uniqueId, overrides) => RefreshToken` — build the record passed
  to `create`. `overrides` already contains a complete default token
  (`lookupId`, `token`, `user`, `family`, `expiresAt`, `consumed`); custom
  factories can add required columns while preserving those values.

## Checks

User adapter:

- capabilities and required methods from core;
- create, find, update, delete round-trip;
- `findOneByTwoConditions` OR semantics and empty-condition handling;
- atomic `incrementLoginAttempts` under concurrency;
- duplicate `username`/`email` translation on create, update, and
  `findOneAndUpdate`;
- concurrent atomic compare-and-set via `findOneAndUpdate`;
- `$gt`, `$gte`, `$lt`, `$lte`, and `$ne` query operators;
- sensitive fields omitted by default and returned with `includeSensitive:
  true`;
- empty filters rejected by default and accepted with `allowEmptyFilter: true`.

Refresh-token adapter:

- capabilities and required methods from core;
- create, find by `lookupId`/`token`, delete round-trip;
- duplicate `token` and `lookupId` translation on create and
  `findOneAndUpdate`;
- concurrent replay rejection (exactly one winner claiming `consumed: false`);
- selective `deleteMany` by family and user;
- empty and all-`undefined` `deleteMany` filters reject without deleting data,
  while `allowEmptyFilter: true` opts in;
- token hashes omitted by default and returned with `includeSensitive: true`;
- empty `findOne`/`findOneAndUpdate` filters fail closed and honor
  `allowEmptyFilter: true`.

## Notes

- The suite is test-runner agnostic: `assert*` functions return promises and do
  not import Vitest, Jest, or Node's test runner.
- Core requires adapters to declare `capabilities` matching
  `REQUIRED_ADAPTER_CAPABILITIES`. Missing capabilities fail at startup in
  `@cred-kit/core` services and `@cred-kit/express`, and this suite fails too.
- `update(id, updates)` on refresh-token adapters is checked for presence but
  not called: the public `RefreshToken` contract does not expose the internal
  id that method expects.
- `@cred-kit/mongo-storage` runs this suite in its own test suite.
