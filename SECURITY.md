# Security Policy

## Supported versions

The published packages are pre-1.0. The current release lines are `0.2.x` (`@cred-kit/core` and
`@cred-kit/mongo-storage`) and `0.3.x` (`@cred-kit/smtp` and `@cred-kit/express`). Security fixes
are made against these lines.

| Version | Supported |
|---|---|
| `0.2.x` | Yes |
| `0.3.x` | Yes |
| `< 0.1.0` | No |

This policy covers the published packages:

- `@cred-kit/core`
- `@cred-kit/express`
- `@cred-kit/mongo-storage`
- `@cred-kit/smtp`

The new `@cred-kit/adapter-conformance` test helper is also public but is not part of the runtime
authentication release lines until it publishes. The private workspace apps (`apps/cred-testing`,
`apps/demo`, and `apps/site`) are not published and are not part of the supported release.

cred-kit runs inside a host application. The host owns TLS, CORS, security headers, proxy trust,
secret storage, and the choice of cookie settings outside production. Vulnerabilities in those
areas should be reported to the host application, not to cred-kit. If the problem is in cred-kit's
defaults or in code shipped by one of the packages above, report it here.

## Security guarantees and non-guarantees

cred-kit provides the controls below within the shipped code. Anything not listed is a host or
provider responsibility.

What cred-kit provides:

- **Password storage and policy.** Passwords are bcrypt-hashed (10 rounds by default) and filtered
  through an explicit response allowlist. Registration, reset, password change, and profile updates
  enforce a shared policy: NFKC normalization, 8–72 characters and UTF-8 bytes, an uppercase letter
  and a digit, and a local common-password screen. The screen is a bundled list, not an external
  breached-password service.
- **Brute-force resistance.** Account lockout (5 failures / 15 minutes by default), equal
  `Invalid Credentials` responses for unknown, locked, expired-unverified, and wrong-password
  logins, and a dummy bcrypt comparison when no usable account exists. Express rate limiters are
  in-memory per process by default; use `rateLimitStoreFactory` and edge limits for distributed
  protection.
- **Token and session handling.** Refresh, verification, and reset tokens are opaque lookup values
  with bcrypt-hashed secrets. Refresh rotation is an atomic compare-and-set; replay revokes the
  family. Access tokens are 15-minute HS256 JWTs with `tokenVersion`; password reset/change and
  explicit OAuth linking increment it and revoke refresh tokens. Verification and reset tokens are
  single-use and expire, and password-reset links carry the token in the `#token=` fragment.
- **Browser transport.** Double-submit CSRF protection, exact-origin checks against configured
  `clientUrl`/`backendUrl` origins on unsafe requests, `httpOnly` auth cookies, `secure` by default
  in production, `sameSite` configuration with cross-site cookies requiring `none` + `secure`, and
  AES-256-GCM encryption of the refresh cookie using a key derived from `jwtSecret` (HKDF-SHA256)
  or an explicit `cookieEncryptionKey`. OAuth uses `state` and PKCE S256 with an `httpOnly`
  verifier cookie, and never auto-links accounts by email.
- **Adapters.** Storage and email adapters are validated against declared capabilities and method
  contracts at startup. The bundled Mongo adapter enforces connection/TLS rules, model collision
  checks, write allowlists, and schema validation on updates; bundled SMTP/Resend enforces TLS and
  sender-address validation.
- **Audit logging.** Audit writes are fire-and-forget through a bounded queue; successful events,
  security audit actions, and `requestId` attribution are supported. Audit metadata is redacted and
  length-capped, and audit retention is configurable (90 days by default). Failures never fail the
  audited request.

What cred-kit does not guarantee:

- **No transactional storage across collections.** The contract requires atomic compare-and-set and
  unique constraints, not multi-document transactions. Flows such as password reset or account
  deletion perform sequenced writes; a crash between steps is handled with best-effort rollback or
  cleanup, not a distributed transaction. Audit writes and account-deletion audit cleanup are
  best-effort and may be dropped or fail; audit logs are not tamper-proof or a durable outbox.
- **No absolute timing or enumeration guarantee.** Responses and token work are aligned where
  documented, but database/network timing and email side effects are not constant-time or fully
  hidden.
- **No email delivery guarantee.** Email is sent through the configured provider; delivery,
  retries, and sender reputation are provider concerns. Some security notifications (new login,
  password changed, OAuth linked, account deleted) are best-effort. Forgot-password persists the
  token before sending asynchronously and does not report send failures to the caller.
- **No protection for a compromised host or dependency.** cred-kit does not defend against
  compromised process memory, database credentials, `jwtSecret`, `cookieEncryptionKey`, adapter
  code, TLS termination, or an attacker who controls the host application. It does not supply CORS,
  Helmet/CSP, reverse-proxy configuration, or TLS.
- **No external identity guarantees.** OAuth relies on the provider's verification of email
  ownership and the correctness of the host's OAuth client credentials; it does not protect against
  a compromised or malicious identity provider.
- **No standalone brute-force or credential-stuffing protection.** Default in-memory rate limits do
  not span processes or hosts, and there is no CAPTCHA or WAF.
- **Adapter conformance is not a security audit.** `@cred-kit/adapter-conformance` is a test-time
  package (currently `0.0.0`, first release `0.1.0` pending) that checks the documented adapter
  contract with executable checks. Passing it does not prove the durability, isolation, or security
  of a custom backend or deployment.

Host responsibilities include TLS, CORS, security headers/CSP, `trust proxy`, secret storage and
rotation (including `jwtSecret`, `cookieEncryptionKey`, and `cookies.previousEncryptionKeys`),
a shared rate-limit store in production, a provisioned audit adapter if audit logs are required,
log redaction/monitoring (treat logs as sensitive even though errors and audit metadata are
sanitized), and a real readiness check instead of the default health route.

## Reporting a vulnerability

Use GitHub private vulnerability reporting:

<https://github.com/NehanAhmed/cred-kit/security/advisories/new>

The repository's Security page shows the "Report a vulnerability" action, which means private
reporting is enabled. Do not open a public issue, discussion, or pull request for a vulnerability.

Include:

- The affected package and version.
- Your Node.js version and operating system.
- The adapter configuration in use (database, email, framework).
- A minimal reproduction, if possible.
- The impact and any known preconditions.
- Relevant logs with secrets, tokens, passwords, and personal data removed.

Do not include real user data, production credentials, or live access tokens. Do not test against
systems you do not own or have permission to test.

This project does not publish a response-time SLA. Please allow time for a fix before public
disclosure.
