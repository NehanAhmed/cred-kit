---
'@cred-kit/core': minor
---

Harden authentication flows and session revocation.

- OAuth accounts are matched by provider id, never auto-linked by email. Existing-account collisions
  return `OAUTH_ACCOUNT_EXISTS`; explicit linking adds the provider id without changing `provider` or
  disabling password login. New OAuth accounts require a provider-verified email.
- Password-reset links point at the client with the token in a `#token=` fragment, and
  `resetPassword` takes the token in the request body.
- Logout accepts the refresh cookie alone and revokes the token's whole `{ family, user }` set.
- Access tokens carry `tokenVersion`; password reset, password change, and explicit OAuth linking
  increment it and revoke refresh tokens.
- Storage adapters must declare `capabilities`; core validates adapter contracts at runtime.
- Add resend-verification cooldown and unverified-account expiry/reclaim, plus recovery when the
  initial verification email fails.
