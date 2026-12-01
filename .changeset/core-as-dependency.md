---
"@cred-kit/express": patch
"@cred-kit/mongo-storage": patch
"@cred-kit/smtp": patch
---

Depend on `@cred-kit/core` instead of declaring it a peer dependency.

All three adapters import core at runtime (token helpers, audit actions, email
templates), so a strict package manager with `autoInstallPeers=false` previously
failed with `ERR_MODULE_NOT_FOUND` unless the host installed `@cred-kit/core`
explicitly. Core is now a regular dependency of each adapter, so installing
`@cred-kit/express` or `@cred-kit/mongo-storage` pulls the matching core version
automatically. `express`, `mongoose`, `nodemailer`, `cookie-parser`, and
`express-rate-limit` stay peer dependencies because the host must own those
singletons.
