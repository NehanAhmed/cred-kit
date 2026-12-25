---
'@cred-kit/smtp': minor
---

Support the hardened email intents.

- `sendPasswordReset(email, resetUrl)` now accepts the complete client reset URL built by core,
  validates that it is an absolute `http(s)` URL with a `#token=` fragment, and embeds it unchanged.
- Add `sendOAuthAccountLinked(email, provider)` for explicit OAuth-link security notifications.
- Verification links remain built from `BACKEND_URL` and `authPathPrefix`; reset links no longer
  use those options.
