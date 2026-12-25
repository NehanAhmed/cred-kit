---
'@cred-kit/express': minor
---

Align the Express adapter with the hardened core contracts.

- Add `POST /auth/resend-verification` and `core.passwordResetPageUrl` configuration; reset tokens
  are submitted in the JSON body to `POST /auth/reset-password`.
- Logout no longer requires an access token, and OAuth callback redirects distinguish
  `oauth_account_exists` from `oauth_failed`. Explicit link routes preserve the local provider.
- Access-token guards verify the user still exists, is verified, and matches `tokenVersion`.
  `createAuthGuard` now requires `userDatabase` or `verifySession`.
- Validate adapter capabilities/contracts at startup and expose `CredHealthConfig` and
  `CredSessionVerifier` types.
- Add the resend-verification rate limit and use canonical anti-enumeration responses.
