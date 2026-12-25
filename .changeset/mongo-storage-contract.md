---
'@cred-kit/mongo-storage': minor
---

Implement the hardened storage contract.

- Declare the required adapter capabilities.
- Add user `tokenVersion`, `verificationSentAt`, and `unverifiedExpiresAt` with a partial TTL index
  for unverified accounts.
- Add refresh-token `tokenVersion` and enforce unique `token` plus partial unique `lookupId` indexes.
- Make `ready()` wait for the connection and every model's `init()` so indexes exist before serving
  traffic.
- Map legacy users without `tokenVersion` to `0` and run the shared conformance suite in tests.
