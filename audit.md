# cred-kit Security & Production-Readiness Audit

**Audit date:** 2026-12-12  
**Scope:** `packages/core`, `packages/express`, `packages/mongo-storage`, `packages/smtp`, their public contracts, and the way the Express adapter composes them.  
**Method:** static source review of the current working tree; no production system was tested.  
**Verdict:** **Not production-ready for a high-value authentication product yet.** The bundled MongoDB flow has several genuinely good controls (atomic refresh-token claim, single-use verification/reset consumption, hashed token secrets, strict cookie defaults, timing-safe CSRF compare, TLS-by-default SMTP). The gaps below are mostly at the boundaries: account-state leakage, OAuth identity semantics, session revocation, adapter safety, configuration fail-open behavior, and operational controls.

This is intentionally written from the perspective of a maintainer of a package used by large applications: the question is not "does the happy path work?" but "what does an attacker, a careless integrator, or a bad deploy do to it?"

---

## How to read this document

- **Critical** — can lead to account takeover, forged identity, or a broken session-security guarantee.
- **High** — practical account enumeration, denial of service, session theft/retention, or a production deployment that silently loses a security control.
- **Medium** — meaningful hardening gap or a security control that is easy to disable/misconfigure.
- **Low** — defense-in-depth, API design, documentation, and operational maturity.
- Every finding lists the **affected package(s)**, the **files**, the **root problem**, the **real-world impact**, and a short **fix direction**.
- Findings are independent unless explicitly cross-referenced. Fixing the "top blockers" first gives most of the risk reduction.

### Production blockers (fix before exposing to real users)

1. Account-state checks before password verification leak which accounts exist and whether they are locked/unverified/OAuth (01, 11, 13, 12).
2. OAuth can create "verified" identities from unverified provider e-mail and can silently re-link an existing account (02, 03, 04).
3. Password-reset and session lifecycle has URL leakage and non-revocable access tokens (05, 06, 07).
4. The adapter contract does not enforce the atomicity/uniqueness assumptions that the refresh-token replay defense depends on (08).
5. Registration has a permanent dead-end: no resend verification, no unverified-account expiry, and account deletion when e-mail fails (09, 10).
6. Production safety is not fail-closed: insecure cookies, HTTP origins, in-memory rate limits, and a no-op health check can all ship silently (17, 18, 30, 31).
7. The package cannot be used without MongoDB/SMTP even when a host supplies its own adapters (24, 25).

---

## Summary

| Severity | Count | IDs |
|---|---:|---|
| Critical | 9 | 01–09 |
| High | 29 | 10–38 |
| Medium | 24 | 39–62 |
| Low | 16 | 63–78 |
| **Total** | **78** | |

The count is intentionally above the requested minimum because several findings are independent failure modes in the same subsystem (for example, five different ways the login endpoint discloses account state).

---

# Critical findings

## 01. Login reveals account state before the password is checked

**Severity:** Critical  
**Affected:** `@cred-kit/core` (exposed by `@cred-kit/express`)  
**Where:** `packages/core/src/services/auth.service.ts:241-292`

**Root problem:** The login service checks, in order: account lockout, `provider !== 'local'`, and `!isVerified`, and only then runs `bcrypt.compare`. Each branch returns a distinct error (`ACCOUNT_LOCKED`, `INVALID_LOGIN_METHOD` with the provider name, `EMAIL_NOT_VERIFIED`). None of those checks requires the correct password.

**Impact:** An attacker can submit any password for a known e-mail/username and learn:
- whether the account exists;
- whether it is currently locked;
- whether it is a local, Google, or GitHub account;
- whether the e-mail is verified.

That is a complete account-state oracle, and it enables targeted lockout, phishing, OAuth-specific attacks, and verification-bypass attempts. The README claims "generic invalid-credential responses"; the code does not deliver that promise.

**Fix:** Verify the password first, using a dummy bcrypt hash when no user exists, then return one generic `INVALID_CREDENTIALS` response. Only reveal "verify your e-mail" after the correct password was supplied, and preferably by sending another verification e-mail rather than by response text.

---

## 02. Every new OAuth user is marked e-mail-verified, even when the provider says otherwise

**Severity:** Critical  
**Affected:** `@cred-kit/core`, `@cred-kit/express`  
**Where:** `packages/core/src/services/oauth.service.ts:59-99`; caller validation in `packages/express/src/helpers/oauth.helper.ts:174-181, 300-307`

**Root problem:** `isEmailVerified` is correctly required before linking an existing account, but the new-user branch hard-codes `isVerified: true` regardless of the input flag. The service even receives `isEmailVerified` and ignores it for creation.

**Impact:** If a provider returns an e-mail address that It has not verified (or if the host's custom OAuth strategy passes `isEmailVerified: false`), cred-kit creates a local account that claims verified ownership of that address. Hosts commonly trust `isVerified` for access decisions, e-mail ownership, or account recovery. This is an identity-verification bypass and can also squat a victim's e-mail address so the real owner cannot register.

**Fix:** Set `isVerified: input.isEmailVerified`; if the provider did not verify the e-mail, either reject the login or create an unverified account that must complete cred-kit's normal verification flow before login.

---

## 03. OAuth placeholder addresses are marked verified

**Severity:** Critical  
**Affected:** `@cred-kit/core`, `@cred-kit/express`, `@cred-kit/smtp` (downstream e-mail safety)  
**Where:** `packages/core/src/services/oauth.service.ts:88-99`; `packages/express/src/helpers/oauth.helper.ts:242-267, 300-307`

**Root problem:** When GitHub does not return a verified e-mail (API failure, missing scope, no verified address), the GitHub helper returns `email: undefined`. The core then creates the account with the synthetic address `${profileId}@github.oauth` and still sets `isVerified: true`.

**Impact:** A user can obtain a "verified" cred-kit account without ever proving control of a real e-mail. The synthetic address is not deliverable, so the account can never receive security notifications or password-reset mail (although OAuth accounts are blocked from reset). Any host that treats `isVerified` or the e-mail domain as a trust signal is bypassed. It also creates unclaimed pseudo-identities in the user table.

**Fix:** Never mark a synthetic address verified. Either require a verified provider e-mail for OAuth signup, or create a clearly unverified account and force a verification step; do not invent an `@provider.oauth` address as a real identity.

---

## 04. OAuth auto-links and flips an existing local account without re-authentication

**Severity:** Critical  
**Affected:** `@cred-kit/core`, `@cred-kit/express`  
**Where:** `packages/core/src/services/oauth.service.ts:59-79`; `packages/express/src/controllers/oauth.controller.ts:117-150`

**Root problem:** If a provider returns a verified e-mail matching an existing user, the account is linked immediately. If that user was local, `provider` is changed to Google/GitHub, which disables password login (documented limitation). There is no authenticated-session requirement, no confirmation e-mail, and no security notification.

**Impact:** Anyone who can authenticate a provider account with the victim's e-mail can attach that provider identity to the victim's local account and silently change how the account authenticates. In shared-device/shared-Google-account settings this is account takeover of the local session model. The victim's password stops working, and the change is invisible unless they inspect their profile. Existing refresh tokens are not revoked.

**Fix:** Require an authenticated session and a fresh confirmation (password or e-mail link) before linking. Do not automatically flip `provider`; treat provider linking as a separate, explicit account-setting action, revoke existing sessions, and notify the user.

---

## 05. Password-reset token is placed in the query string of a client redirect

**Severity:** Critical  
**Affected:** `@cred-kit/express`, `@cred-kit/smtp`  
**Where:** `packages/express/src/controllers/auth.controller.ts:165-170`; `packages/express/src/router.ts:63`; `packages/smtp/src/helpers/email.helper.ts:179-183`

**Root problem:** The reset e-mail links to `GET /api/auth/reset-password/:token`. That route redirects to `${clientUrl}/reset-password?token=<token>`. The token is therefore in the browser URL, the `Location` header, reverse-proxy access logs, browser history, and any `Referer` sent by third-party scripts/assets loaded on the reset page.

**Impact:** A one-hour password-reset bearer token can leak to analytics, support tools, shared links, screenshots, or logs. Anyone who obtains it can change the password, and the reset also revokes all refresh tokens. This is a direct account-takeover primitive with a broad leak surface.

**Fix:** Do not put the token in a query string. Use a URL fragment (`#token=...`) that the SPA reads and immediately removes, or render a form on the API origin that POSTs the token in the body. Add `Referrer-Policy: no-referrer` and `Cache-Control: no-store` on the redirect/response.

---

## 06. Logout requires a valid access token, so an expired session cannot revoke its refresh token

**Severity:** Critical  
**Affected:** `@cred-kit/express`  
**Where:** `packages/express/src/router.ts:48`; `packages/express/src/controllers/auth.controller.ts:83-99`; `packages/core/src/services/auth.service.ts:402-428`

**Root problem:** `POST /auth/logout` is mounted with `requireAuth`, which only accepts a valid access-token cookie. The logout service itself only needs the refresh token. After 15 minutes (or after the access cookie is removed/stolen), the client can no longer call logout, even though the refresh token remains valid for up to seven days.

**Impact:** "Logout" on a device whose access token expired does nothing server-side. A stolen refresh token remains usable. A compromised user who wants to terminate a session but has an expired access token cannot do so; clearing the browser cookie does not revoke the server-side token. This undermines the core promise of refresh-token rotation.

**Fix:** Allow logout with a valid refresh cookie even when the access token is missing/expired, and revoke that refresh token/family idempotently. Keep access-token verification only for "log out all sessions" if such a route is added.

---

## 07. Access tokens remain valid after password reset, password change, and account deletion

**Severity:** Critical  
**Affected:** `@cred-kit/core`, `@cred-kit/express`  
**Where:** `packages/core/src/services/auth.service.ts:737-772`; `packages/core/src/services/profile.service.ts:116-146, 224-251`; `packages/express/src/middleware/auth.middleware.ts:23-40`; `packages/express/src/middleware/auth.middleware.ts:59-73`

**Root problem:** Those flows delete refresh tokens (`deleteMany({ user })`) but do not invalidate already-issued access JWTs. The JWT has no `jti`, token version, or user-status check, and both the internal guard and `createAuthGuard` only verify the signature and `tokenType`. Account deletion removes the user row, but a still-valid access token is accepted for host routes until it expires.

**Impact:** An attacker who stole an access token keeps access for up to the configured access-token lifetime after the victim resets the password, changes it, or deletes the account. The AGENTS/README wording ("password change and account deletion delete all user tokens") creates a false sense of security; only refresh tokens are deleted. Deleted/disabled users can still use host routes protected by `createAuthGuard` because it never checks whether the user still exists.

**Fix:** Add a `tokenVersion`/`sessionVersion` claim and check it against the user (or a revocation store) in the guard; increment it on password change/reset, provider change, and deletion. Alternatively shorten access-token TTL and maintain a revocation list; update the docs to state exactly what is and is not revoked.

---

## 08. The adapter contract cannot enforce the atomicity that refresh-token replay protection depends on

**Severity:** Critical (conditional on custom adapters)  
**Affected:** `@cred-kit/core`, `@cred-kit/express`, all third-party adapter authors  
**Where:** `packages/core/src/types/deps.types.ts:40-68`; `packages/express/src/config.ts:303-323, 434-446`; `packages/core/src/services/auth.service.ts:430-582`

**Root problem:** The contract documents `findOneAndUpdate` as atomic, and the replay defense assumes:
- `lookupId` is unique;
- `create` translates native duplicate-key errors;
- `findOneAndUpdate({ lookupId, consumed: false })` is a true compare-and-set;
- `deleteMany` cannot be called without a filter;
- `delete(token)` means "delete by the stored token hash".

None of that is enforceable by the interface, and the startup validation in `@cred-kit/express` only checks that the method names are functions. A custom SQL adapter can implement read-then-write, return stale rows, or ignore the `consumed` filter. The result is silent reuse of refresh tokens and undetected family revocation failures.

**Impact:** A host that follows the documented "bring your own adapter" path can lose the package's most important security property while all tests still pass. This is the classic adapter-library failure: the contract is a comment, not a test.

**Fix:** Publish an adapter conformance suite that tests atomic CAS, the `$gt/$gte/$lt/$lte/$ne` operators, duplicate-key translation, empty-filter rejection, and refresh replay under concurrency. Add explicit capability requirements (transactions or compare-and-set) to the interface/types and fail startup when a capability is missing.

---

## 09. There is no way to resend a verification e-mail, and unverified accounts never expire

**Severity:** Critical  
**Affected:** `@cred-kit/core`, `@cred-kit/express`, `@cred-kit/mongo-storage`  
**Where:** `packages/express/src/router.ts:46-68` (no resend route); `packages/core/src/services/auth.service.ts:279-292`; `packages/mongo-storage/src/models/user.model.ts:33-59`

**Root problem:** Registration always sends a 24-hour verification link, but there is no resend endpoint, no "replace unverified account" path, and no TTL/cleanup for unverified users. `login` requires `isVerified`, and re-registration returns `USER_EXISTS`.

**Impact:** If the verification e-mail is lost, delayed, caught by a spam filter, or the token expires, the user is permanently locked out. The e-mail/username is also permanently squatted: a victim cannot register their own address after someone pre-registers it. This is both a denial of service and an account pre-hijacking primitive, and it will generate constant support load in production.

**Fix:** Add a resend-verification endpoint with per-account cooldown, allow replacing/reclaiming unverified accounts after a short TTL, and add a TTL/cleanup job or partial index for unverified users. Do not leave accounts in a state with no recovery path.

---

# High-severity findings

## 10. A failed verification e-mail deletes the user, and a failed delete leaves an orphaned account

**Severity:** High  
**Affected:** `@cred-kit/core`  
**Where:** `packages/core/src/services/auth.service.ts:93-118`

**Root problem:** Registration inserts the user, then awaits the e-mail send; on failure it deletes the user. If the delete itself fails, the code throws `USER_DELETION_FAILED` but the user remains, with no verification e-mail and no resend path. The original mailing error is swallowed.

**Impact:** A transient SMTP outage can destroy a user's registration, or worse, leave an unverifiable account that blocks the address forever. The error message asks the user to contact support, which is not a production-grade recovery path. The delete is also not transactional with the insert.

**Fix:** Do not delete the account on e-mail failure. Keep it in a `pending_verification` state, return a clear retryable response, and use an outbox/queue to deliver the e-mail with retries. If deletion is truly required, log and surface the orphan condition and provide a reclaim path.

---

## 11. Login has a timing oracle for existing accounts because there is no dummy password hash

**Severity:** High  
**Affected:** `@cred-kit/core`  
**Where:** `packages/core/src/services/auth.service.ts:222-293`

**Root problem:** For an unknown username/e-mail, the service returns immediately. For a known local account, it runs bcrypt (10 rounds) before returning. The response time difference is measurable over a network and much easier to exploit than the explicit error messages in finding 01.

**Impact:** An attacker can enumerate valid accounts even if the visible errors are later made generic. This also enables timing-based detection of account state (locked, unverified, OAuth) when those branches are moved.

**Fix:** When no user is found, compare the submitted password against a fixed dummy bcrypt hash and then return the same generic error. Keep the code path and response time as close as possible; do not short-circuit on user existence.

---

## 12. Account lockout is remotely triggerable and has a race that allows more than the configured attempts

**Severity:** High  
**Affected:** `@cred-kit/core`  
**Where:** `packages/core/src/services/auth.service.ts:241-258, 295-313`

**Root problem:** Any attacker who knows an account identifier can submit five bad passwords and lock the account for 15 minutes. The lock check happens before password verification, so a correct password cannot bypass an active lock. The increment/lock sequence is also non-atomic: concurrent requests can each read a count below the threshold and perform more guesses before one of them arms the lock. The re-arm logic intentionally lets an attacker re-lock the account as soon as the previous lock lapses.

**Impact:** A cheap, repeatable account-level denial of service. An attacker can keep a victim locked out indefinitely with a few requests every 15 minutes, and distributed requests can exceed the intended guess budget. This is especially damaging for shared IP/NAT users and for administrative accounts.

**Fix:** Make the counter-and-lock update atomic in the adapter (single conditional update), add per-account progressive delays/CAPTCHA instead of a hard lock, notify the account owner, and provide an unlock path. Consider locking on IP+account rather than account alone.

---

## 13. Registration explicitly discloses whether an e-mail or username exists

**Severity:** High  
**Affected:** `@cred-kit/core`, `@cred-kit/express`  
**Where:** `packages/core/src/services/auth.service.ts:35-50, 72-85`; `packages/express/src/controllers/auth.controller.ts:65-71`

**Root problem:** The pre-check returns `USER_EXISTS` with `400` before any work is done; the duplicate-key path does the same. The error does not say which field matched, but the binary "exists / does not exist" is enough.

**Impact:** Account enumeration for e-mail addresses and usernames, which feeds phishing, credential stuffing, and the lockout attack in 12. Combined with the OAuth/registration flows, it also identifies which addresses are already squatted.

**Fix:** Return a neutral response ("If the address is available, check your inbox") and send an e-mail that either verifies a new account or tells an existing user to log in. Add rate limiting per identifier and keep the timing profile flat.

---

## 14. Login and registration are CSRF-exempt, and the package performs no Origin/Referer validation

**Severity:** High  
**Affected:** `@cred-kit/express`  
**Where:** `packages/express/src/middleware/csrf.middleware.ts:16-38, 87-97`; `packages/express/src/router.ts:46-47`

**Root problem:** `POST /auth` and `POST /auth/login` bypass the CSRF middleware by design, and nothing else validates the request's `Origin` or `Referer`. Double-submit CSRF depends on the browser not being able to set a custom header cross-site, but login/registration need no header at all.

**Impact:** Login CSRF: an attacker can silently log a victim into the attacker's account, causing the victim's subsequent data/activity to land in the attacker's account, or use the victim's browser to create accounts. In `sameSite: 'none'` deployments (needed for cross-site SPAs), this is easier to reach. The package has no origin allowlist, so a host cannot opt into a safe default.

**Fix:** Validate `Origin`/`Referer` against `clientUrl`/`backendUrl` for every unsafe request, including login/registration. Add an explicit trusted-origin config with an exact match, and only exempt login from the double-submit token when the origin check passes.

---

## 15. The CSRF token is not bound to a session and is not rotated at login

**Severity:** High  
**Affected:** `@cred-kit/express`  
**Where:** `packages/express/src/middleware/csrf.middleware.ts:53-98`; `packages/express/src/helpers/cookie.helper.ts:69-90`

**Root problem:** A random token is stored in a long-lived, non-httpOnly cookie and compared to the header. It is never tied to the authenticated session, and it survives login/logout for up to the refresh-token max age (seven days). Anyone who can write a cookie for the domain (a sibling subdomain, a cookie-tossing proxy, or an XSS on any same-site origin) can pre-seed a known token.

**Impact:** Session fixation of the CSRF token: the attacker knows the token that will be accepted after login, weakening the double-submit defense. The long lifetime means a leaked token stays valid across sessions. If a host sets `cookies.domain` to a parent domain, every subdomain can read the non-httpOnly token.

**Fix:** Rotate the CSRF token on login, logout, and privilege change; bind it to a session identifier and sign it with a server key; use a short lifetime; avoid parent-domain cookies and use `__Host-` names.

---

## 16. No `__Host-` cookie prefix and a configurable `Domain` allow cookie injection/theft from sibling subdomains

**Severity:** High  
**Affected:** `@cred-kit/express`  
**Where:** `packages/express/src/helpers/cookie.helper.ts:50-90`; `packages/express/src/config.ts:583-601`

**Root problem:** Cookie names default to `token`, `refreshToken`, `csrfToken`, and `oauth_state`; all are set with `path` and optionally `domain`. `__Host-` prefixes are not supported, and the config permits a parent-domain cookie. The manual cookie parser in `request.helper.ts:32-52` takes the first matching cookie, so duplicate cookies from different paths/domains can shadow the legitimate one.

**Impact:** A compromised or attacker-controlled sibling subdomain can set a cookie named `csrfToken` (or, with `Domain`, the auth cookies) for the parent domain. Even if the auth cookies are httpOnly, the CSRF cookie is readable and can be used to bypass double-submit. Duplicate-cookie shadowing can also cause forced logout or session confusion. Multi-tenant deployments on shared domains are especially exposed.

**Fix:** Default all auth/CSRF cookie names to `__Host-` (no `Domain`, `Path=/`, `Secure`), reject `cookies.domain` in production unless explicitly opted in with a warning, and make the cookie parser reject duplicate names instead of taking the first.

---

## 17. Secure cookies can silently be disabled in production

**Severity:** High  
**Affected:** `@cred-kit/express`  
**Where:** `packages/express/src/config.ts:550-601, 766-777`

**Root problem:** `secure` defaults to `NODE_ENV === 'production'`, but a host can pass `cookies.secure: false` and the resolver accepts it. If `NODE_ENV` is unset, misspelled (`Prod`, `production `), or the process is started differently in production, the default is also `false`. There is no production-mode guard.

**Impact:** All auth cookies travel over plaintext HTTP, where any network observer can steal the access/refresh token and CSRF token. This is a silent, catastrophic deployment mistake that the library could prevent.

**Fix:** In production, refuse to start unless `cookies.secure === true` (or provide an explicitly named `dangerouslyAllowInsecureCookies` escape hatch for local testing). Do not infer security from an environment variable alone.

---

## 18. `clientUrl`, `backendUrl`, Resend base URL, and e-mail links all accept plain HTTP in production

**Severity:** High  
**Affected:** `@cred-kit/express`, `@cred-kit/smtp`  
**Where:** `packages/express/src/config.ts:351-372`; `packages/smtp/src/helpers/email.helper.ts:55-73`; `packages/smtp/src/lib/http.ts:104-125`

**Root problem:** The URL validators accept both `http:` and `https:` with no environment awareness. The OAuth authorization callback, verification links, and password-reset links are all allowed to be HTTP. The Resend API client also accepts an HTTP base URL.

**Impact:** OAuth authorization codes, e-mail verification tokens, reset tokens, and Resend API keys can be transmitted in clear text. Redirects to an HTTP `clientUrl` also expose any token appended to the URL. This is a production-only configuration trap; development works, so it ships.

**Fix:** Require `https:` in production for `clientUrl`, `backendUrl`, `BACKEND_URL`, and `RESEND_BASE_URL`; allow `http:` only for `localhost`/`127.0.0.1` in non-production. Add the check to startup validation, not just docs.

---

## 19. Token-bearing responses and redirects have no `Cache-Control: no-store` / `Referrer-Policy`

**Severity:** High  
**Affected:** `@cred-kit/express`  
**Where:** `packages/express/src/helpers/api.helper.ts:11-31`; `packages/express/src/controllers/auth.controller.ts:73-171`; `packages/express/src/router.ts:42-44`

**Root problem:** `sendSuccess`/`sendError` never set cache or referrer headers. The login/refresh responses set cookies, `GET /auth/csrf-token` returns a token in the body, and the reset redirect puts a token in the URL. Express also emits ETags for JSON by default.

**Impact:** Shared caches/CDNs, browser back-forward caches, and corporate proxies can retain authentication responses. The reset redirect's `Referer` can leak the token to any third-party asset on the reset page. Conditional requests/ETags on token endpoints add another cache surface.

**Fix:** Set `Cache-Control: no-store`, `Pragma: no-cache`, and `Vary: Cookie` (or `private`) on all auth/profile/CSRF responses; set `Referrer-Policy: no-referrer` on redirects; disable ETags for token-bearing responses. This is response-level security the host cannot reliably add from outside the router.

---

## 20. Access JWTs have no issuer, audience, token version, or `jti`

**Severity:** High  
**Affected:** `@cred-kit/core`, `@cred-kit/express`  
**Where:** `packages/core/src/helpers/auth.helper.ts:93-137`; `packages/express/src/middleware/auth.middleware.ts:23-40`

**Root problem:** Tokens are signed with HS256 and contain `{ id, email, username, tokenType: 'access' }` plus `iat`/`exp`. Verification checks only the signature, expiry, and `tokenType`. It does not check `iss`, `aud`, a `jti`, or a per-user token version.

**Impact:** Any service that shares the same `jwtSecret` can mint tokens accepted by this package. A token from a staging or sibling service can be replayed against production if the secret is reused. There is no way to revoke a single token or all tokens for a user without waiting for expiry. This is a systemic session-security gap, not just a missing claim.

**Fix:** Add and verify `iss` and `aud` derived from configuration, add a `jti` and a per-user `tokenVersion`, and check the version in the guard (or maintain a small revocation store). Consider asymmetric signing for multi-service deployments.

---

## 21. `jwtSecret` validation only checks length, so low-entropy and placeholder secrets pass

**Severity:** High  
**Affected:** `@cred-kit/core`, `@cred-kit/express`  
**Where:** `packages/core/src/helpers/auth.helper.ts:84-92`; `packages/express/src/config.ts:753-764`

**Root problem:** `assertJwtSecret` accepts any string of 32+ characters, including 32 spaces, `"changeme"` repeated, a public example value, or a human-memorable phrase. It does not trim, reject known defaults, or measure entropy.

**Impact:** A production deployment can pass validation with a guessable signing key. Because the same secret also derives the refresh-cookie encryption key (`cookie.helper.ts:13-15`), a weak secret compromises both the JWT and the encrypted refresh cookie.

**Fix:** Reject whitespace-only, known placeholder, and low-entropy secrets; require a random 32-byte value (for example base64url) and document generation. Consider a separate cookie-encryption key rather than reusing the JWT secret.

---

## 22. The auth guard authenticates deleted, disabled, or revoked users

**Severity:** High  
**Affected:** `@cred-kit/express`  
**Where:** `packages/express/src/middleware/auth.middleware.ts:23-73`

**Root problem:** The guard verifies the JWT only. It never checks that the user still exists, is verified, is not locked/disabled, or that the token version matches. The internal profile routes later call `getProfile` and would return 404 for a deleted user, but host routes protected by `createAuthGuard` have no such check.

**Impact:** Account deletion and password reset/change do not immediately cut off access. A deleted user's stolen access token can still reach host APIs for the remaining token lifetime. There is no way to disable an account or force a global logout.

**Fix:** Load a minimal user/session record in the guard (or verify a token version/revocation claim) and reject deleted/disabled/version-mismatched users. Cache the lookup briefly if database round-trips are a concern.

---

## 23. `createAuthGuard` is exported without CSRF or rate-limit helpers for host routes

**Severity:** High  
**Affected:** `@cred-kit/express`  
**Where:** `packages/express/src/index.ts:66-79`; `packages/express/src/middleware/csrf.middleware.ts` (not exported); `packages/express/src/middleware/rate-limit.middleware.ts` (not exported)

**Root problem:** The package tells hosts to protect their own routes with `createAuthGuard`, but the CSRF middleware and limiter factory are internal. A host that adds a state-changing route (`POST /api/orders`, `DELETE /api/account`, etc.) gets authentication but no CSRF protection and no standard limiter.

**Impact:** Host routes become CSRF-vulnerable even though the package appears to provide a complete security layer. With `sameSite: 'strict'` the risk is reduced, but cross-site deployments use `none`, and the default does not protect against same-site/subdomain attacks. This is an integration trap, not just a missing feature.

**Fix:** Export a `createCsrfProtection`/`csrfGuard` for host routers and a limiter factory, document the required middleware order, and add an example of a protected host route. Alternatively, return a middleware bundle (`cred.security`) that hosts can mount.

---

## 24. Database and e-mail are mandatory, with no no-op/in-memory adapter or feature flags

**Severity:** High  
**Affected:** `@cred-kit/express`, `@cred-kit/core`  
**Where:** `packages/express/src/config.ts:177-210`; `packages/core/src/services/auth.service.ts:21-30, 584-696`; `packages/express/src/runtime.ts:63-91`

**Root problem:** `credExpress` requires both `database` and `email` at startup. There is no in-memory adapter for tests, no no-op e-mail adapter, no `email: false`, and no `requireEmailVerification`/`disableLocalAuth` switches. An OAuth-only deployment or a prototype still has to stand up MongoDB and SMTP (or hand-write fakes) even though the OAuth path never needs e-mail. Core's `register`/`forgotPassword` hard-require an `EmailAdapter`.

**Impact:** The package cannot be evaluated or used in serverless/edge, OAuth-only, or "bring your own everything" scenarios without running unnecessary infrastructure. That pushes integrators toward writing their own auth or unsafe fake adapters. It also makes the "adapter-based" promise misleading: adapters are injection points, but the feature set is not negotiable.

**Fix:** Make `email` optional and gate verification/reset routes on its presence; add `requireEmailVerification: false`; ship an in-memory adapter for development/tests and a documented no-op adapter for OAuth-only mode. Add explicit feature flags rather than requiring fake services.

---

## 25. Static imports and required peer dependencies make MongoDB/Nodemailer non-optional at install and runtime

**Severity:** High  
**Affected:** `@cred-kit/express` (and every host using custom adapters)  
**Where:** `packages/express/package.json` (dependencies/peerDependencies); `packages/express/src/index.ts:1-4`; `packages/express/src/runtime.ts:1-3`; `packages/mongo-storage/src/index.ts:1`; `packages/smtp/src/index.ts:1-4`

**Root problem:** `@cred-kit/express` has hard runtime dependencies on `@cred-kit/mongo-storage` and `@cred-kit/smtp`, imports both eagerly, and declares `mongoose` and `nodemailer` as required peers. Even a host that supplies a SQL user adapter and a custom e-mail adapter must install and load Mongoose and Nodemailer.

**Impact:** Larger attack surface and bundle, slower cold starts, peer-dependency install failures, and incompatibility with edge/serverless runtimes that cannot load Mongoose/Nodemailer. It directly contradicts the "bring your own adapter" design and is the concrete version of the user's observation that the adapters are not optional.

**Fix:** Split the composition layer into optional subpath packages (for example `@cred-kit/express/mongo`, `@cred-kit/express/smtp`), use dynamic imports only when those options are selected, and declare `mongoose`/`nodemailer` as optional peers. Keep the core express package free of DB/mail imports.

---

## 26. Adapter queries fail open on empty filters, and only `deleteMany` guards against unbounded operations

**Severity:** High  
**Affected:** `@cred-kit/mongo-storage` (contract also affects custom adapters)  
**Where:** `packages/mongo-storage/src/adapters/user.adapter.ts:50-70, 107-113`; `packages/mongo-storage/src/adapters/auditLog.adapter.ts:43-44, 64-87`; `packages/mongo-storage/src/adapters/refreshToken.adapter.ts:59-60, 179-190`

**Root problem:** `findOne({})` returns the first user, `find({ user: undefined })` returns all audit logs, and `findOne({})` on refresh tokens returns an arbitrary token. Only `deleteMany` rejects an empty filter. The comments present this as Mongo-consistent behavior, but for an authentication adapter it is a fail-open default: a missing `userId` should return nothing, not somebody's record.

**Impact:** A programming mistake in a host service that calls `findOne({ id: undefined })`, `getAuditLogs({ userId: undefined })`, or a custom adapter with the same semantics can expose or operate on another account. Combined with the public adapter API and the lack of runtime validation in core, this is a realistic cross-account data leak/denial vector.

**Fix:** Make user, refresh-token, and audit reads fail closed on empty/undefined identity filters. Require an explicit `allowEmptyFilter` for administrative use. Apply the same rule to custom adapters and test it.

---

## 27. `strict: false` on create/update enables mass assignment and schema bypass

**Severity:** High  
**Affected:** `@cred-kit/mongo-storage`  
**Where:** `packages/mongo-storage/src/adapters/user.adapter.ts:116-131, 138-158, 197-219`; `packages/mongo-storage/src/adapters/refreshToken.adapter.ts:107-122, 151-177`

**Root problem:** Both adapters write with `strict: false` so fields outside the schema are persisted. `buildUserUpdate` strips `id`/timestamps/empty password, but it does not restrict the remaining field set. Any caller that reaches the public adapter with a `Partial<User>` (or a host that passes parsed request data) can set `isVerified`, `provider`, `googleId`, `githubId`, `loginAttempts`, `lockoutUntil`, `lastIp`, etc.

**Impact:** Mass assignment of security-sensitive fields. A single host mistake turns a profile update or a custom admin route into privilege/identity manipulation. It also lets unexpected fields into the database where indexes, validators, and `toPublicUser` do not know about them.

**Fix:** Use a strict schema/allowlist for writes, remove `strict: false`, and add explicit `$set` field allowlists per operation. If legacy fields must be accepted, do it through a named migration, not an implicit adapter escape hatch.

---

## 28. Password hashes and token hashes are returned by default because schema fields are not `select: false`

**Severity:** High  
**Affected:** `@cred-kit/mongo-storage`, `@cred-kit/core`  
**Where:** `packages/mongo-storage/src/models/user.model.ts:6-60`; `packages/mongo-storage/src/adapters/user.adapter.ts:23-45`; `packages/core/src/types/auth.types.ts:1-22, 75`; `packages/core/src/services/oauth.service.ts:46-100`

**Root problem:** `password`, `verificationToken`, `resetPasswordToken`, and their lookup hashes are ordinary selected fields. `toUser` returns the whole document, and the core `User` type includes password/tokens. Public core functions such as `findOrCreateOAuthUser` return a full `User`. Only `toPublicUser` strips fields, and only for profile responses.

**Impact:** A host that returns a core service result, logs it, or forwards it to a client can leak bcrypt hashes and token material. Even with bcrypt, offline cracking and correlation attacks become possible. The package's "password and token material stripped from every returned user" claim is not true at the adapter/core boundary.

**Fix:** Set `select: false` on password and all token/lookup fields, explicitly `select('+password')` in the few login/password-change queries, and make adapter/core return public DTOs by default. Never expose the storage `User` type as a public service result.

---

## 29. Index creation is not awaited, so uniqueness/TTL guarantees can be missing at first request or after a schema change

**Severity:** High  
**Affected:** `@cred-kit/mongo-storage`, `@cred-kit/express`  
**Where:** `packages/mongo-storage/src/index.ts:40-49`; `packages/mongo-storage/src/models/user.model.ts:96-113`; `packages/mongo-storage/src/models/refresh-token.model.ts:39-48`; `packages/mongo-storage/src/models/audit-log.model.ts:43-44`

**Root problem:** `ready()` only awaits `connection.asPromise()`. It never awaits `Model.init()`/index creation. Mongoose builds indexes asynchronously when `autoIndex` is on; a host connection may set `autoIndex: false`, and existing deployments do not get index changes applied. There is no migration/`syncIndexes` step. The refresh-token and user uniqueness guarantees, plus the TTL cleanup, are therefore deployment-dependent.

**Impact:** During the index-build window (or forever with `autoIndex: false`), duplicate e-mails/usernames and duplicate `lookupId` values can be written. Refresh-token rotation/replay detection assumes exactly one token per lookup. Missing TTL indexes cause unbounded table growth and expired-token accumulation. This is a silent data-integrity/security regression that tests with a fresh in-memory server may not catch.

**Fix:** Await `Model.init()` for all models before returning the router, document/provide a migration step for production (`syncIndexes` or explicit migrations), fail startup if required indexes are missing, and add an integration test that starts with a cold database.

---

## 30. The default health check is a no-op and reports healthy while MongoDB/e-mail are down

**Severity:** High  
**Affected:** `@cred-kit/express`  
**Where:** `packages/express/src/config.ts:716-737`; `packages/express/src/router.ts:89-100`; `packages/express/src/runtime.ts:57-91`

**Root problem:** `resolveHealth` defaults `check` to `() => Promise.resolve()`. The route returns `{ status: 'ok' }` without checking the Mongo connection, the e-mail transport, or adapter readiness. `createCoreRuntime` never wires the storage/mail health into this config.

**Impact:** Kubernetes/load balancers keep sending traffic to an instance whose database connection is dead. Auth requests fail, but `/health` says everything is fine, preventing failover and making incidents worse. The README claims "check adapter health"; the default does not.

**Fix:** Default the check to a bounded Mongo ping plus (optionally) e-mail verification, with a short timeout and a cached result. Return 503 on failure; allow hosts to override it with their own readiness check.

---

## 31. Rate limiting defaults to a per-process in-memory store, so production scaling bypasses the limits

**Severity:** High  
**Affected:** `@cred-kit/express`  
**Where:** `packages/express/src/middleware/rate-limit.middleware.ts:9-21`; `packages/express/src/config.ts:196-201, 698-708`; `README.md:486-489`

**Root problem:** If `rateLimitStoreFactory` is omitted, `express-rate-limit` uses its MemoryStore. Counters are per process and reset on restart. The docs warn about this, but the code does not fail closed or warn loudly in production.

**Impact:** With two app instances, an attacker gets double the attempts; with autoscaling, effectively unlimited attempts. A restart clears lockout/brute-force counters. The auth endpoints still have the account lockout, but registration/forgot-password/OAuth abuse limits disappear. This is a standard production security control that is off by default.

**Fix:** Require a shared store in production (or refuse to start without one), ship a Redis example, and log a startup error/warning when the in-memory store is selected in `NODE_ENV=production`.

---

## 32. Rate limiting happens after JSON and cookie parsing

**Severity:** High  
**Affected:** `@cred-kit/express`  
**Where:** `packages/express/src/router.ts:84-105`

**Root problem:** The router mounts `express.json()` and `cookieParser()` globally before the route limiters. An attacker can send a stream of large or deeply nested JSON bodies to `/api/auth/login` or an unknown `/api/*` path, consuming body-parser CPU/memory before any limiter runs. Unknown paths inside the router also parse the body.

**Impact:** Request-body DoS and limiter bypass for expensive parsing work. The 10 KB default helps, but a flood of 10 KB bodies still costs CPU, and the host may mount a larger global parser (see 34). Rate limiting should be the cheapest possible gate, before parsing.

**Fix:** Mount the limiter middleware before `express.json()`/`cookieParser()` (or at least before body parsing for auth routes), keep the body limit small, and ensure unknown paths do not parse bodies. Consider a coarse global limiter at the host level.

---

## 33. `req.ip` is used for rate limits and audit logs without validating `trust proxy`

**Severity:** High  
**Affected:** `@cred-kit/express`  
**Where:** `packages/express/src/helpers/request.helper.ts:5-9`; `packages/express/src/middleware/rate-limit.middleware.ts:9-21`; `README.md:479-482`

**Root problem:** The package reads `req.ip` but does not own or validate Express's `trust proxy` setting. If the host does not set it behind a reverse proxy, every request appears to come from the proxy IP, so one attacker can exhaust the shared limiter and lock out all users. If the host sets it permissively, an attacker can spoof `X-Forwarded-For` and bypass rate limits and poison audit IPs.

**Impact:** Either a global denial of service (all users share one bucket) or a rate-limit/audit bypass, depending on deployment. `express-rate-limit` has validation warnings, but they do not fix the underlying configuration. This is a common production failure mode for auth libraries.

**Fix:** Provide an explicit `trustProxy`/`trustedProxyHops` option, document it with the deployment topology, validate it at startup, and use `express-rate-limit`'s IP key helper. Do not silently trust headers.

---

## 34. Core configuration accepts unsafe values without bounds

**Severity:** High  
**Affected:** `@cred-kit/core`, `@cred-kit/express`  
**Where:** `packages/core/src/config.ts:32-49`; `packages/express/src/config.ts:766-784`; `packages/express/src/config.ts:739-785`

**Root problem:** `resolveConfig` is a plain spread merge. It accepts `passwordHashRounds: 1`, `tokenHashRounds: 0`, `lockoutThreshold: 0`, `lockoutDurationMs: 0`, `verificationTokenTtlMs: 0`, `resetTokenTtlMs: 0`, `auditMaxLimit: 0`, or `accessTokenExpiry: 'bogus'`. `undefined` values can overwrite defaults. There is no Zod schema, no lower/upper bound, and no startup failure for dangerous values.

**Impact:** A typo or environment-variable bug can disable lockout, make tokens expire instantly, make bcrypt trivially cheap, or make an invalid JWT expiry throw on every login. Security settings should fail closed; this configuration fails open. The same gap applies to `health.rateLimit` (not validated at all) and `jsonBodyLimit` (no upper bound).

**Fix:** Validate the entire resolved config with a strict schema: minimum bcrypt cost (for example 12), positive lockout thresholds/durations, maximum token TTLs, valid `expiresIn` syntax, audit limits within a safe range, and body limits with a sane maximum. Reject unknown/undefined overrides at startup.

---

## 35. Core services perform no runtime validation, and Mongo filters accept operator objects

**Severity:** High  
**Affected:** `@cred-kit/core`, `@cred-kit/mongo-storage`  
**Where:** `packages/core/src/services/auth.service.ts:21-30, 210-225, 584-603`; `packages/core/src/services/profile.service.ts:41-50`; `packages/core/src/types/deps.types.ts:10-12`; `packages/mongo-storage/src/helpers/database.helper.ts:12-17`; `packages/mongo-storage/src/adapters/user.adapter.ts:50-70`

**Root problem:** Core is advertised as framework-agnostic, but its only input validation is TypeScript. A JavaScript caller or a host that forgets the Express Zod middleware can pass `{ email: { $ne: null } }`, `{ id: undefined }`, or other operator objects directly into Mongo filters. `toMongoFilter` passes keys/values through without stripping `$` operators, and `findOne` fails open on empty filters.

**Impact:** NoSQL operator injection, arbitrary-user lookup, data leakage, and authentication logic confusion in any deployment that uses core services directly (the documented framework-agnostic use case). The Express adapter is protected by Zod, which hides the weakness until someone uses the core package as intended.

**Fix:** Validate service inputs with the exported Zod schemas (or a dedicated runtime schema) at the core boundary, reject keys beginning with `$`/containing `.` in adapter filters, and use `mongoose.sanitizeFilter` as defense-in-depth. Do not rely on the transport adapter for security validation.

---

## 36. Account deletion requires only a valid access token, with no password/re-auth or notification

**Severity:** High  
**Affected:** `@cred-kit/core`, `@cred-kit/express`  
**Where:** `packages/express/src/router.ts:75`; `packages/express/src/controllers/profile.controller.ts:79-87`; `packages/core/src/services/profile.service.ts:224-251`

**Root problem:** `DELETE /profile/me` is protected by the access cookie and CSRF, but it asks for no password, no recent re-authentication, and no e-mail confirmation. It hard-deletes the user and refresh tokens immediately.

**Impact:** A stolen access token, a shared device, or an XSS-driven same-origin request can irreversibly delete the account. The user receives no warning e-mail and has no grace period. This is a destructive action that should be at least as protected as password change.

**Fix:** Require the current password or a recent re-auth/e-mail confirmation, send a notification before/after deletion, and consider a soft-delete/grace period. Rate-limit and audit the deletion with the initiating context.

---

## 37. Concurrent refreshes trigger a false "reuse detected" and revoke the whole family

**Severity:** High  
**Affected:** `@cred-kit/core`  
**Where:** `packages/core/src/services/auth.service.ts:472-562`

**Root problem:** The atomic claim correctly allows only one refresh. But a legitimate second tab/request that raced the first sees the token as consumed, treats it as reuse, and deletes the family. The successor created by the first request can be deleted before or after it is returned, depending on timing. The code's re-check closes the write window but does not prevent the user-visible logout.

**Impact:** Ordinary browser behavior (two tabs refreshing at once, a retried request after a timeout, mobile radio handoff) can log the user out of all devices. An attacker who obtains any previously consumed refresh token can also deliberately trigger family revocation, causing a denial of service. Security controls should not be trivially weaponizable by normal clients.

**Fix:** Add a short rotation grace window that accepts the immediately previous token idempotently (returning the same successor) or serialize rotation per family with a lock. Detect true reuse only outside the grace period, and notify on revocation.

---

## 38. E-mail delivery is synchronous with retries, tying up auth requests for minutes

**Severity:** High  
**Affected:** `@cred-kit/core`, `@cred-kit/smtp`  
**Where:** `packages/core/src/services/auth.service.ts:93-118, 658-682`; `packages/smtp/src/lib/http.ts:279-338`; `packages/smtp/src/lib/transporter.ts:146-170`

**Root problem:** Registration and forgot-password await the e-mail adapter. The Resend client does up to 3 attempts with backoff and a 10s timeout each; SMTP has 10s/30s timeouts. A slow/unreachable provider keeps the HTTP request open and consumes a server connection/worker for seconds to minutes. The SMTP pool has only five connections by default.

**Impact:** A provider outage or a deliberate flood of registrations/resets becomes an application-level DoS. The request may time out at the proxy while the account has already been created and the e-mail may still be sent, creating inconsistent state. The five-connection SMTP pool serializes under load.

**Fix:** Move e-mail delivery to an outbox/queue with retries and idempotency keys; return immediately after persisting the pending message. Add a circuit breaker, a global send concurrency limit, and a shorter per-request timeout.

---

# Medium-severity findings

## 39. Resend accepts an HTTP base URL and sends the API key over plaintext

**Severity:** Medium  
**Affected:** `@cred-kit/smtp`  
**Where:** `packages/smtp/src/lib/http.ts:104-125, 288-299`

**Root problem:** `normalizeBaseUrl` allows both `http:` and `https:`. The `Authorization: Bearer <apiKey>` header is then sent to whatever base URL the host configured.

**Impact:** A misconfigured or attacker-influenced `RESEND_BASE_URL` leaks the Resend API key and e-mail contents over the network. The same client could be pointed at an internal HTTP service, creating an SSRF-like primitive if the host lets users influence configuration.

**Fix:** Require `https:` for any non-localhost base URL; allow HTTP only for explicit local test endpoints. Validate the host against an allowlist if configurability is retained.

---

## 40. Account deletion leaves audit logs with the user's IP, user-agent, and metadata for 90 days

**Severity:** Medium  
**Affected:** `@cred-kit/core`, `@cred-kit/mongo-storage`  
**Where:** `packages/core/src/services/profile.service.ts:224-251`; `packages/mongo-storage/src/models/audit-log.model.ts:43-44`

**Root problem:** `deleteAccount` deletes refresh tokens and the user row but does not delete or anonymize audit logs. The logs still reference the deleted user id and contain IP, user-agent, e-mail/username metadata, and provider events. The TTL is a fixed 90 days.

**Impact:** A user who deletes their account still has personal data retained, which is a GDPR/CCPA and user-trust problem. The package has no documented retention policy, and the logs are inaccessible to the user after deletion (the user row is gone), so they cannot exercise data-subject rights through the normal route.

**Fix:** Delete or anonymize audit entries as part of deletion (or retain them with a documented legal basis and a pseudonymized user id), make retention configurable, and document the policy. Consider not storing raw e-mail/username in audit metadata at all.

---

## 41. Audit failures are silent, and the configured logger is never passed to core

**Severity:** Medium  
**Affected:** `@cred-kit/core`, `@cred-kit/express`  
**Where:** `packages/core/src/helpers/audit.helper.ts:4-22`; `packages/core/src/services/auth.service.ts:40-49` (and every `logAuditEvent` call); `packages/express/src/runtime.ts:86-91`

**Root problem:** `logAuditEvent` accepts an optional `logger`, but every core service calls it with only `{ auditDatabase }`. The Express `logger` is used for request errors but never reaches audit writes. When `auditDatabase.create` throws, the catch block has no logger, so the event is dropped with no trace.

**Impact:** A storage outage silently disables the security audit trail. Operators see neither the failed event nor a metric. For an authentication package, losing failed-login/refresh-reuse/account-deletion audit events during an incident is a serious observability gap.

**Fix:** Pass the host logger into every audit call, add a metric/counter for dropped events, and consider a bounded in-memory fallback queue. Audit being "best effort" is fine; being invisible is not.

---

## 42. Per-account rate limits are missing for verification and password-reset e-mails

**Severity:** Medium  
**Affected:** `@cred-kit/express`  
**Where:** `packages/express/src/config.ts:245-301`; `packages/express/src/router.ts:51-63`

**Root problem:** Limits are IP-based only. There is no per-e-mail/per-account cooldown for `POST /auth/forgot-password` or verification resend (which does not exist). An attacker with a botnet or an IPv6 range can trigger unlimited reset e-mails to a victim, and each request overwrites the previous token.

**Impact:** E-mail bombing, provider cost/abuse, and invalidation of the victim's previous reset link. It can also be used to probe whether an address exists if timing/behavior differs. Per-IP limits do not protect a specific account.

**Fix:** Add a per-account (hashed identifier) cooldown and a maximum sends-per-hour, independent of IP. Return the same generic response and do not reveal whether the account exists.

---

## 43. Forgot-password returns a generic body but its timing differs sharply for existing accounts

**Severity:** Medium  
**Affected:** `@cred-kit/core`, `@cred-kit/express`  
**Where:** `packages/core/src/services/auth.service.ts:584-696`; `packages/express/src/controllers/auth.controller.ts:133-147`

**Root problem:** For an unknown e-mail, the service performs one DB lookup and returns. For an existing local account, it generates/updates a token, awaits audit, and awaits the e-mail transport (with retries). The controller normalizes the visible message, but not the elapsed time.

**Impact:** Account enumeration even when the response body is identical. The difference is largest when SMTP/Resend is slow, which is exactly when the endpoint is most likely to be attacked.

**Fix:** Always enqueue the same work (or always return after a fixed, short delay), never await the provider on the request path, and keep a constant response shape. Add a per-account cooldown.

---

## 44. Usernames are not normalized, and the unique index is case-sensitive

**Severity:** Medium  
**Affected:** `@cred-kit/core`, `@cred-kit/mongo-storage`  
**Where:** `packages/core/src/services/auth.service.ts:32-38`; `packages/core/src/services/profile.service.ts:182-190`; `packages/mongo-storage/src/models/user.model.ts:6-10`; `packages/core/src/validators/auth.validators.ts:33-47`

**Root problem:** E-mail is lowercased, but username is not trimmed, lowercased, Unicode-normalized, or validated with a character allowlist. The unique index uses the default binary collation, so `Admin`, `admin`, and `admin ` can be different accounts. OAuth-generated usernames are lowercase alphanumeric, but local/profile usernames can be anything within 3–30 characters.

**Impact:** Visual impersonation, duplicate-looking accounts, login confusion, and potential homoglyph/Unicode attacks. A user can register `Admin` while the real admin is `admin`; support staff and users cannot tell them apart. It also makes uniqueness checks inconsistent.

**Fix:** Canonicalize usernames (trim, NFKC, lowercase or a documented case-insensitive collation), enforce an allowlist/reserved-name list, and create a case-insensitive unique index. Apply the same rules in registration, profile update, and OAuth username generation.

---

## 45. Password policy is weak, caps passwords at 25 characters, and has no breached-password check

**Severity:** Medium  
**Affected:** `@cred-kit/core`  
**Where:** `packages/core/src/validators/auth.validators.ts:3-15, 49-51`

**Root problem:** The policy requires 8+ characters, one uppercase letter, and one digit, with a maximum of 25 and no lowercase/symbol requirement. There is no check against common/breached passwords, no Unicode normalization, and no server-side maximum on the login password. The error message says "below 30 characters" while the limit is 25.

**Impact:** Users choose predictable passwords that satisfy the composition rules, and passphrases longer than 25 characters are rejected. Composition rules are no longer recommended; length and breach screening matter more. This weakens resistance to credential stuffing.

**Fix:** Use a minimum of 12 (or 8 with breach screening), a maximum of 64–128, NFKC normalization, and a breached-password check (k-anonymity HIBP or a local list). Keep a server-side maximum on login input and fix the inconsistent message.

---

## 46. Email verification is a GET request and can be consumed by link scanners

**Severity:** Medium  
**Affected:** `@cred-kit/express`, `@cred-kit/smtp`  
**Where:** `packages/express/src/router.ts:50`; `packages/express/src/controllers/auth.controller.ts:122-131`; `packages/smtp/src/helpers/email.helper.ts:173-178`

**Root problem:** The verification token is in the URL path, and the GET route performs the state-changing verification. Corporate mail scanners, link previews, and security gateways often fetch links before the user clicks. The token is also exposed to access logs and browser history.

**Impact:** An account can be verified without the user's action (low direct harm, but it breaks the proof-of-inbox semantics), or the scanner can consume the single-use token so the real user's click fails. The token remains in logs.

**Fix:** Prefer a POST confirmation page/button, or use a fragment-based token that the client submits. At minimum, set `Referrer-Policy: no-referrer`, avoid logging the token, and make verification idempotent so a scanner does not break the user's click.

---

## 47. Audit logging is awaited, not fire-and-forget as documented

**Severity:** Medium  
**Affected:** `@cred-kit/core`  
**Where:** `packages/core/src/helpers/audit.helper.ts:4-22`; all service call sites

**Root problem:** `logAuditEvent` is `async` and every service awaits it. The README and types describe it as fire-and-forget. A slow audit write therefore adds latency to login, register, refresh, and password reset; a hung adapter can block the request until the driver timeout.

**Impact:** Audit storage becomes a synchronous dependency of authentication, contrary to the design goal. Under audit-store load, login latency spikes and request workers are exhausted. The "outage cannot fail the operation" claim is only true for thrown errors, not for slowness.

**Fix:** Enqueue audit events to a bounded in-process queue or background worker and return without awaiting the write. If the queue is full, drop with a metric (security tradeoff documented), or use a durable outbox if audit completeness is required.

---

## 48. The e-mail reset-link TTL is configured separately from core's reset-token TTL

**Severity:** Medium  
**Affected:** `@cred-kit/core`, `@cred-kit/smtp`  
**Where:** `packages/smtp/src/helpers/email.helper.ts:5-6, 36-37, 160-163`; `packages/core/src/config.ts:24-25, 40`; `packages/express/src/config.ts:202-203`

**Root problem:** The e-mail template computes its displayed expiry from `email.resetTokenTtlMs` (default one hour), while the actual token expiry comes from `core.resetTokenTtlMs`. The Express config forwards both independently. There is no derivation or validation that they match.

**Impact:** Users can be told the link is valid for one hour when it expires in ten minutes, or vice versa. The former causes failed resets/support load; the latter weakens the security expectation. It is a classic duplicated-configuration drift.

**Fix:** Pass the resolved core TTL into the e-mail adapter, or remove the e-mail TTL option and derive the display from the same source. Validate equality at startup if both remain.

---

## 49. `authPathPrefix` is independent of Express `basePath`, so links silently point to the wrong route

**Severity:** Medium  
**Affected:** `@cred-kit/express`, `@cred-kit/smtp`  
**Where:** `packages/smtp/src/helpers/email.helper.ts:22-41, 88-114`; `packages/smtp/src/index.ts:24-34`; `packages/express/src/config.ts:186-192`

**Root problem:** The e-mail adapter builds links from `BACKEND_URL` + `authPathPrefix` (default `/api/auth`), while the Express router builds its mount from `basePath` (default `/api`). The two are not connected, and the docs require the host to set both consistently. A mismatch produces verification/reset links that 404 or hit the wrong service.

**Impact:** Users cannot verify/reset, creating the permanent-lockout scenario in 09. If the prefix points at another service, tokens can be sent to an unintended origin. This is a configuration trap that only appears in production because the defaults match in the happy path.

**Fix:** Derive `authPathPrefix` from the express `basePath` when the bundled e-mail service is constructed, or add a startup check that the resolved values match. Expose one `publicAuthBaseUrl` instead of two independent settings.

---

## 50. SMTP authentication can be configured without TLS

**Severity:** Medium  
**Affected:** `@cred-kit/smtp`  
**Where:** `packages/smtp/src/lib/transporter.ts:121-170`; `packages/smtp/src/index.ts:132-151`

**Root problem:** `requireTLS` defaults to `true` when `SMTP_SECURE` is false, but the host can set `requireTLS: false`. If `SMTP_SECURE` is also false (port 587), Nodemailer may authenticate over a plaintext connection when the server does not offer STARTTLS. There is no production guard.

**Impact:** SMTP username/password and e-mail contents (including verification/reset tokens) can be transmitted in clear text. This is especially dangerous for hosted SMTP providers that allow AUTH on a non-TLS connection.

**Fix:** Refuse `requireTLS: false` when credentials are configured, and require TLS in production. Allow an explicit localhost-only escape hatch for test servers.

---

## 51. `EMAIL_FROM` is not validated as an address and can contain header-injection characters

**Severity:** Medium  
**Affected:** `@cred-kit/smtp`  
**Where:** `packages/smtp/src/helpers/email.helper.ts:43-49`; `packages/smtp/src/lib/transporter.ts:179-189`

**Root problem:** `parseFromAddress` only checks for a non-empty string. It does not reject CR/LF, display-name syntax, multiple addresses, or invalid domains. Nodemailer/Resend may reject some values at send time, but the failure occurs after a user is created; a malicious or buggy config can also spoof headers.

**Impact:** Startup succeeds with an invalid sender, so registration fails and deletes users (10) or password-reset e-mails fail. If newline characters reach a transport that does not sanitize them, header injection is possible. This is a configuration validation gap with security relevance.

**Fix:** Parse and validate `EMAIL_FROM` as a single RFC 5322 address, reject CR/LF and control characters, and fail at startup.

---

## 52. There is no outbox/idempotency at the service layer, so retries can duplicate or lose mail

**Severity:** Medium  
**Affected:** `@cred-kit/core`, `@cred-kit/smtp`  
**Where:** `packages/core/src/services/auth.service.ts:93-118, 632-696`; `packages/smtp/src/lib/http.ts:279-338`

**Root problem:** The Resend client generates an `Idempotency-Key` per request/retry, which is good, but core has no durable record of "this verification/reset e-mail was queued/sent." A retried registration (after a client timeout) can create a second account? Unique constraints block it; a retried forgot-password can send multiple e-mails and overwrite tokens. A crash between DB write and send loses the message.

**Impact:** Duplicate e-mails, confusing multiple reset links, lost verification messages, and no auditable delivery state. The user-facing failure in 09 remains.

**Fix:** Add an outbox table with message id, recipient hash, type, token id, status, attempt count, and idempotency key. Send from a worker, dedupe by key, and expose a resend path.

---

## 53. OAuth has no PKCE, no nonce, and uses a non-constant-time state comparison

**Severity:** Medium  
**Affected:** `@cred-kit/express`  
**Where:** `packages/express/src/helpers/oauth.helper.ts:68-101`; `packages/express/src/controllers/oauth.controller.ts:57-100`

**Root problem:** The authorization-code flow sends `state` but no PKCE `code_challenge`/`code_verifier`; Google is used via userinfo rather than OIDC ID-token validation, so there is no nonce. The state comparison is `cookieState !== queryState` (`oauth.controller.ts:83`), not a timing-safe comparison.

**Impact:** PKCE protects against authorization-code interception in mobile/desktop or redirect-URI weaknesses; without it, a leaked code plus client secret is enough. The state timing issue is low in practice over a network, but the code is security-sensitive and should use `crypto.timingSafeEqual`. No nonce means no protection against ID-token replay if the flow is later changed to validate ID tokens.

**Fix:** Add PKCE S256 with a per-flow verifier stored in an httpOnly cookie (or encrypted state), use a timing-safe compare, and add a nonce if/when switching to OIDC ID-token validation.

---

## 54. OAuth callback hard-codes `SameSite=Lax`, overriding the host's cookie policy

**Severity:** Medium  
**Affected:** `@cred-kit/express`  
**Where:** `packages/express/src/controllers/oauth.controller.ts:146-148`; `packages/express/src/helpers/cookie.helper.ts:69-90`

**Root problem:** `setAuthCookies(..., 'lax')` is called for OAuth callbacks. This ignores `cookies.sameSite: 'none'` (required for truly cross-site SPAs) and changes a host's `strict` policy. The comment explains why Lax was chosen, but the resulting cookies may not be sent on the SPA's cross-site API requests after the redirect.

**Impact:** In a cross-site deployment, OAuth login appears to succeed but the session is unusable because the browser will not send the Lax cookies on subsequent fetch requests. Hosts may then switch the global policy to `none`, weakening CSRF protection. In a same-site deployment, the temporary policy change is confusing but not fatal.

**Fix:** Honor the configured `sameSite` for the auth cookies (the callback response itself can set cookies regardless of the request's site), or add a separate `oauthCallbackSameSite` option with documented semantics. Do not silently override a security setting.

---

## 55. The `sameSite: 'strict'` default makes cross-site SPAs unusable and pushes hosts toward `none`

**Severity:** Medium  
**Affected:** `@cred-kit/express`  
**Where:** `packages/express/src/config.ts:406-416, 550-601`; `README.md:468-475`

**Root problem:** Auth cookies default to `strict`. If `clientUrl` and `backendUrl` are different sites (for example `app.vercel.app` and `api.onrender.com`), the browser will not send the cookies on API requests, so login/refresh/profile all fail. The only documented workaround is `sameSite: 'none'`, which removes the SameSite protection and makes the double-submit/Origin checks the only defense.

**Impact:** Integrators are forced into a weaker CSRF posture or a same-site deployment they may not have. The default is secure for same-site apps but is a production blocker for a large class of modern deployments, and the package does not detect the mismatch.

**Fix:** Detect cross-site `clientUrl`/`backendUrl` at startup and warn/throw, provide a documented `sameSite: 'none'` + exact-origin + CSRF configuration, and ensure login/registration Origin validation is mandatory in that mode.

---

## 56. The access-token cookie is sent to every path by default

**Severity:** Medium  
**Affected:** `@cred-kit/express`  
**Where:** `packages/express/src/config.ts:569-600`; `packages/express/src/helpers/cookie.helper.ts:75-79`

**Root problem:** `accessTokenPath` defaults to `/`, so the httpOnly access cookie is attached to static assets, health checks, file downloads, and any other endpoint on the origin. The refresh cookie is scoped to `${basePath}/auth`, but the access token is not similarly minimized.

**Impact:** A larger exposure surface for server logs, third-party middleware, and any endpoint that accidentally echoes cookies. It also increases the impact of a same-origin proxy misconfiguration. Least privilege for cookies is a basic hardening step.

**Fix:** Default the access-token path to the API base path (for example `${basePath}`) or a dedicated `/api` scope, and document that host routes outside that path need the path adjusted.

---

## 57. Refresh-cookie encryption derives its key from `jwtSecret` with a plain SHA-256, with no key separation or rotation

**Severity:** Medium  
**Affected:** `@cred-kit/express`  
**Where:** `packages/express/src/helpers/cookie.helper.ts:13-27`

**Root problem:** `deriveRefreshCookieKey` is `SHA-256(jwtSecret)`. The same secret is used to sign access JWTs and to encrypt refresh cookies. There is no HKDF context string, no separate configurable key, no key id/version in the ciphertext, and no rotation path.

**Impact:** Compromise of the JWT secret compromises both token signing and refresh-cookie confidentiality. Rotating the secret invalidates all refresh cookies (and all access tokens), so operators avoid rotation. A single leaked secret has an unnecessarily broad blast radius.

**Fix:** Use a separate `cookieEncryptionKey` (or HKDF with a `cred-kit refresh cookie v1` context), include a key id in the cookie, and support a rotation window with old+new keys.

---

## 58. There are no security-notification e-mails

**Severity:** Medium  
**Affected:** `@cred-kit/core`, `@cred-kit/smtp`  
**Where:** `packages/core/src/types/deps.types.ts:70-73`; `packages/smtp/src/index.ts:16-50`; no notification calls in `profile.service.ts`/`oauth.service.ts`

**Root problem:** The email adapter exposes only `sendEmailVerification` and `sendPasswordReset`. Password changes, password resets, OAuth linking/unlinking, new-device logins, e-mail changes (not implemented), and account deletion send no notification.

**Impact:** Users cannot detect account takeover or unauthorized changes. A victim whose OAuth account is linked or whose password is changed gets no warning. Security notifications are a baseline expectation for a production auth package and a major detection control.

**Fix:** Extend the adapter with optional notification methods/events (password changed, reset completed, OAuth linked, account deleted, new login) and call them best-effort. Allow hosts to override the templates and disable specific notifications.

---

## 59. Audit metadata and user-agent/IP fields are unbounded and contain PII

**Severity:** Medium  
**Affected:** `@cred-kit/core`, `@cred-kit/express`, `@cred-kit/mongo-storage`  
**Where:** `packages/core/src/services/auth.service.ts:40-49, 603-615`; `packages/express/src/helpers/request.helper.ts:5-9`; `packages/mongo-storage/src/models/audit-log.model.ts:22-38`

**Root problem:** `metadata` is a Mixed field; registration/failed-login events store raw e-mail/username; the user-agent header is stored as-is; IP is stored as-is. No length caps, redaction, or hashing. The HTTP header size limit is the only bound.

**Impact:** Database bloat, PII retention, and potential log-injection/payload issues. An attacker can send very long user-agent strings (within Node's header limit) on every failed login and inflate audit storage. The data is also subject to the deletion gap in 40.

**Fix:** Cap `userAgent`/`ip`/metadata string lengths, hash or redact identifiers where full values are not needed, validate the metadata schema, and make retention configurable.

---

## 60. Audit pagination allows an unbounded `page` and a very large `skip`

**Severity:** Medium  
**Affected:** `@cred-kit/core`, `@cred-kit/express`  
**Where:** `packages/core/src/services/audit.service.ts:8-24`; `packages/express/src/controllers/profile.controller.ts:29-34`

**Root problem:** `page` is clamped to a minimum of 1 but has no maximum. `skip = (page - 1) * limit` can be enormous. `readPageQuery` uses `parseInt`, so `"1e9"` becomes 1, but `"999999999999"` becomes a huge number. The adapter passes it to Mongo's `skip`.

**Impact:** An authenticated user can request a page far beyond the data set, causing a costly `skip` scan, a driver error, or a 500. With the profile limiter, this is limited but still a noisy-neighbor/DoS vector. It also makes pagination semantics unpredictable.

**Fix:** Cap `page` to a reasonable maximum (or switch to cursor pagination), reject non-positive/huge values, and use a stable cursor (`createdAt`, `_id`) instead of `skip`.

---

## 61. Security-relevant events are missing from the audit trail

**Severity:** Medium  
**Affected:** `@cred-kit/express`, `@cred-kit/core`  
**Where:** `packages/core/src/types/audit.types.ts:1-13`; `packages/express/src/middleware/csrf.middleware.ts:87-95`; `packages/express/src/middleware/rate-limit.middleware.ts`; `packages/express/src/controllers/oauth.controller.ts:80-100`

**Root problem:** `AUDIT_ACTIONS` covers login/register/refresh/reset/etc., but there are no events for CSRF failures, rate-limit blocks, OAuth state mismatches, invalid/expired tokens, or authorization failures. The audit logger also has no severity/outcome for "blocked by limiter."

**Impact:** Incident responders cannot see attack patterns (CSRF probes, state brute force, credential stuffing blocked by the limiter, token replay attempts that fail before the service). The audit trail records successful/failed business actions but not the security boundary itself.

**Fix:** Add actions such as `csrf_failure`, `rate_limit_blocked`, `oauth_state_mismatch`, `invalid_token`, and `authorization_failure`; log them with a correlation id and the route. Ensure they cannot fail the request.

---

## 62. Some audit actions are mislabeled, and failed logins for unknown accounts have no identifier

**Severity:** Medium  
**Affected:** `@cred-kit/core`  
**Where:** `packages/core/src/services/auth.service.ts:227-239, 334-349, 639-655`

**Root problem:** A duplicate-key error during login or forgot-password is logged as `profile_update` (copy-paste), which pollutes the audit history. Failed logins for non-existent accounts log only "Invalid credentials" with no attempted username/e-mail, so credential-stuffing detection cannot correlate attempts.

**Impact:** Misleading audit data and weak brute-force detection. Incident response may chase the wrong action or miss a spraying campaign across many accounts.

**Fix:** Add dedicated actions (`login_duplicate_key`, `password_reset_request_duplicate_key`), or remove the unreachable duplicate handling. Log a hashed attempted identifier (never raw PII) on failed login to support correlation, with a documented privacy policy.

---

# Low-severity and operational findings

## 63. Model names can silently collide with host Mongoose models

**Severity:** Low  
**Affected:** `@cred-kit/mongo-storage`  
**Where:** `packages/mongo-storage/src/models/user.model.ts:121-123`; `packages/mongo-storage/src/models/refresh-token.model.ts:50-58`; `packages/mongo-storage/src/models/audit-log.model.ts:46-53`

**Root problem:** `getUserModel` returns `connection.models[name]` if a model with the same name already exists. The default names are generic (`User`, `RefreshToken`, `AuditLog`). A host that already has a `User` model on the same connection gets the package's adapter bound to the host's schema, with no warning. The host schema may lack indexes, pre-save hooks, or token fields.

**Impact:** Silent use of an incompatible schema: missing unique indexes, missing password hooks, missing TTLs, or unexpected `select` behavior. This can break the security guarantees in 08/29 without any error.

**Fix:** Use namespaced model names by default (`CredKitUser`, `CredKitRefreshToken`, `CredKitAuditLog`) or require an explicit schema/model injection. Detect an existing incompatible model and throw with a clear message.

---

## 64. Refresh rotation and family revocation are not transactional

**Severity:** Low (bundled Mongo has compensating checks)  
**Affected:** `@cred-kit/mongo-storage`, `@cred-kit/core`  
**Where:** `packages/core/src/services/auth.service.ts:472-562`; `packages/mongo-storage/src/adapters/refreshToken.adapter.ts:151-190`

**Root problem:** Claiming the old token, creating the successor, and deleting the family are separate operations. The code re-checks the predecessor after creating the successor to close the obvious window, but a process crash or a DB write failure between steps can leave a consumed token without a successor, or a successor without a family. There is no Mongo session/transaction support.

**Impact:** Rare but real inconsistent states: a user is logged out unexpectedly, a successor is orphaned, or a reuse revocation is only partially applied. Under a failover/durability edge case, replay detection may be weaker than intended.

**Fix:** Use a Mongo transaction where supported (replica set), or redesign the token record as a single document state machine with atomic transitions. Document the durability/write-concern assumptions.

---

## 65. Mongo connection options are limited, so TLS/timeouts/pool/buffering are left to URI guesswork

**Severity:** Low  
**Affected:** `@cred-kit/mongo-storage`, `@cred-kit/express`  
**Where:** `packages/mongo-storage/src/index.ts:14-38`; `packages/express/src/config.ts:472-491`

**Root problem:** `MongooseStorageOptions` accepts only `{ uri }` or `{ connection }`. It does not expose `serverSelectionTimeoutMS`, `connectTimeoutMS`, `socketTimeoutMS`, `maxPoolSize`, `bufferCommands`, `autoIndex`, TLS options, or read/write concern. The URI can carry some of these, but not all, and there is no validation or production default.

**Impact:** A host that cannot put options in the URI (or forgets) gets Mongoose defaults: long server-selection timeouts, command buffering, a default pool, and auto-index behavior. During an outage, requests can hang instead of failing fast; under load, the pool may be too small. These are availability risks in an auth path.

**Fix:** Accept a typed `mongooseOptions` object, apply safe defaults in production (short server selection, no buffering, bounded pool), and validate TLS requirements. Document the URI escape hatch for advanced users.

---

## 66. `refreshTokenTtlMs`, `accessTokenExpiry`, and the cookie lifetimes are independent and can drift

**Severity:** Low  
**Affected:** `@cred-kit/express`, `@cred-kit/core`  
**Where:** `packages/core/src/config.ts:32-43`; `packages/express/src/config.ts:578-600, 766-784`

**Root problem:** The JWT lifetime is a string (`accessTokenExpiry`), the access cookie has a separate `accessTokenMaxAgeMs` (default 15 min), the refresh token has `refreshTokenTtlMs`, and the refresh cookie has `refreshTokenMaxAgeMs` (defaults to the core TTL). A host can change one and not the others.

**Impact:** Users receive a cookie that outlives or underlives the token, causing confusing 401s or stale cookies. A too-long access cookie can keep sending an expired token; a too-short refresh cookie forces re-login even though the DB token is valid. This is operational, not a direct vulnerability, but it undermines session predictability.

**Fix:** Derive cookie lifetimes from the core TTLs by default, validate that they are consistent, and expose a single session-lifetime config where possible.

---

## 67. `findOneByTwoConditions` uses `$or`, which is ambiguous when both identifiers are supplied

**Severity:** Low  
**Affected:** `@cred-kit/core`, `@cred-kit/mongo-storage`  
**Where:** `packages/mongo-storage/src/adapters/user.adapter.ts:161-178`; `packages/core/src/services/auth.service.ts:222-225`

**Root problem:** The adapter maps two conditions to `{ $or: [filter1, filter2] }`. The login service passes `{ username }` and `{ email }`; if both are supplied, they do not need to belong to the same user. Mongo returns the first match. The method name suggests both conditions, but the semantics are "either."

**Impact:** Ambiguous identity resolution and unpredictable login behavior if a username matches one account and an e-mail matches another. It is not a direct password bypass (the password is still checked against the returned user), but it is a correctness/security-confusion bug that makes future authorization logic risky.

**Fix:** Rename to `findOneByEitherCondition` or implement true AND semantics for two conditions; for login, use a single explicit `{ $or: [{ username }, { email }] }` with documented precedence. Validate that only one identifier is used or that both resolve to the same account.

---

## 68. The public `oauthCallback` trusts caller-supplied user fields instead of reloading the user

**Severity:** Low  
**Affected:** `@cred-kit/core`  
**Where:** `packages/core/src/services/oauth.service.ts:118-233`; `packages/core/src/types/oauth.types.ts:28-38`

**Root problem:** `oauthCallback` accepts `{ user: { id, email, username, provider }, provider }` from the host's OAuth strategy and signs JWTs from those fields. It does not reload the user from storage or verify that the e-mail/username/provider match the linked account. The Express controller happens to pass a user returned by `findOrCreateOAuthUser`, but the core API is public.

**Impact:** A host that passes stale or attacker-influenced profile fields (for example from a custom Passport strategy) can mint access tokens with incorrect identity claims or link the wrong account. This is an API-design footgun in the "framework-agnostic" layer.

**Fix:** Reload the user by `id` inside `oauthCallback`, verify the provider link, and derive e-mail/username from the database. Treat the input as an id/provider hint, not a trusted identity object.

---

## 69. Public core services and types expose raw password/token-bearing `User` objects

**Severity:** Low  
**Affected:** `@cred-kit/core`  
**Where:** `packages/core/src/types/auth.types.ts:1-22, 75`; `packages/core/src/services/oauth.service.ts:46-100`; `packages/core/src/index.ts:1-15`

**Root problem:** `User` includes `password` and token fields; `findOrCreateOAuthUser` returns `User`; adapter methods return `User`. Only profile responses use `UserWithoutPassword`. The type system encourages hosts to hold and return secrets.

**Impact:** Accidental leakage into logs, JSON responses, or client state. Even if `select: false` is added (28), the public API would still expose the type and force hosts to remember to strip fields.

**Fix:** Make the storage record internal and expose a `PublicUser` DTO from all service boundaries. Keep password/token fields in a separate `UserSecrets` type that never leaves the auth service.

---

## 70. Security documentation overclaims controls that the code does not provide

**Severity:** Low  
**Affected:** repository docs, `@cred-kit/core`, `@cred-kit/express`  
**Where:** `README.md:70-86, 449-481`; `AGENTS.md` invariants; `SECURITY.md`

**Root problem:** The README says "generic invalid-credential responses" (01 contradicts it), "fire-and-forget" audit writes (47 contradicts it), and "password and token material stripped from every returned user" (28/69 contradict it at the core boundary). AGENTS says password change/account deletion delete "all user tokens," but access tokens remain valid (07). The docs also present the adapters as fully swappable without documenting the atomicity contract (08).

**Impact:** Integrators make security decisions based on false guarantees. The package looks more production-ready on paper than it is. In a security review, documentation drift is a finding because it hides risk.

**Fix:** Make the docs match the code, add a "Security guarantees and non-guarantees" section, and link each claim to a test. Update AGENTS/README when behavior changes.

---

## 71. There is no adversarial security test suite for the failure modes above

**Severity:** Low  
**Affected:** all packages  
**Where:** `packages/express/src/__tests__`, `packages/core/src/services/*.test.ts`, `packages/mongo-storage/src/**/*.test.ts`

**Root problem:** The suites cover happy paths, CSRF mechanics, rate limits, refresh rotation, and adapter CRUD. They do not assert:
- response/timing equality for unknown vs. locked vs. unverified accounts;
- OAuth unverified-email creation;
- logout with an expired access token;
- revoked access tokens after password reset/deletion;
- login CSRF/origin rejection;
- empty-filter/operator-injection behavior;
- index readiness on a cold database;
- concurrent refresh behavior;
- huge audit pages.

**Impact:** The current behavior is locked in by tests, and a future fix could regress silently. For a security library, the test suite should encode the threat model, not only the API contract.

**Fix:** Add adversarial tests for each Critical/High finding, including timing-tolerant assertions where practical. Add an adapter conformance suite that third-party adapters can run.

---

## 72. Resend is selected automatically when `RESEND_API_KEY` is present

**Severity:** Low  
**Affected:** `@cred-kit/smtp`  
**Where:** `packages/smtp/src/index.ts:63-77`

**Root problem:** `resolveProvider` returns `resend` whenever `RESEND_API_KEY` is non-empty, unless `provider` is explicit. An unrelated environment variable or a leaked `.env` can silently switch the e-mail provider.

**Impact:** Auth e-mails may be sent from an unexpected account/domain, bypassing the SMTP configuration the host tested. If the key is invalid, login/registration e-mail flows fail. This is an operability/security-configuration surprise.

**Fix:** Require an explicit `provider` in production (or at least when both SMTP and Resend config are present) and log the selected provider at startup. Keep auto-detection for development only.

---

## 73. Usernames allow arbitrary Unicode/HTML/reserved names; there is no reserved-name list

**Severity:** Low  
**Affected:** `@cred-kit/core`, `@cred-kit/express`  
**Where:** `packages/core/src/validators/auth.validators.ts:40-47`; `packages/core/src/services/profile.service.ts:182-190`; `packages/core/src/services/oauth.service.ts:20-35`

**Root problem:** The validator only enforces length 3–30. Usernames can contain `<`, `>`, newlines, bidi control characters, zero-width joiners, and strings like `admin`, `support`, `system`, or a victim's e-mail address. OAuth usernames are sanitized differently, so local and OAuth accounts follow different rules.

**Impact:** Visual impersonation, UI/log injection, and support/social-engineering attacks. If a future template or admin panel renders the username without escaping, it becomes XSS/log injection. Homoglyph attacks are especially hard to spot.

**Fix:** Enforce a clear allowlist (for example `[a-z0-9_.-]`), NFKC normalization, a reserved-name list, and consistent rules across registration, profile update, and OAuth. Store a canonical lowercase form and display the original separately if needed.

---

## 74. Mongoose schema validation is bypassed on update paths

**Severity:** Low  
**Affected:** `@cred-kit/mongo-storage`  
**Where:** `packages/mongo-storage/src/models/user.model.ts:115-119`; `packages/mongo-storage/src/adapters/user.adapter.ts:138-158, 197-219`

**Root problem:** The "local accounts need a password" rule lives in a `pre('save')` hook, which does not run for `findByIdAndUpdate`/`findOneAndUpdate`. The adapter strips empty passwords, which mitigates the obvious case, but other schema invariants (if added later) will not run on updates. `strict: false` further weakens validation.

**Impact:** A future schema rule (required e-mail, provider/password consistency, token format) may be enforced only on create, producing invalid security states via update. This is a latent footgun rather than an exploit today.

**Fix:** Add update-path validation/hooks, use explicit `$set` allowlists, and keep critical invariants in the service layer as well as the schema.

---

## 75. Error logging can capture PII and raw driver errors

**Severity:** Low  
**Affected:** `@cred-kit/express`, `@cred-kit/core`, `@cred-kit/smtp`  
**Where:** `packages/express/src/middleware/error.middleware.ts:25-52`; `packages/express/src/controllers/oauth.controller.ts:111-115, 151-154`; `packages/smtp/src/helpers/email.helper.ts:165-171`

**Root problem:** `config.logger.error(error)` receives the raw error object. Mongoose/Mongo errors can include query filters, field values, and connection details; SMTP/Resend errors include the recipient address; OAuth errors include provider error text. There is no redaction layer or structured logging contract.

**Impact:** Sensitive data (e-mail addresses, user ids, query values, possibly token fragments) can end up in application logs or third-party log aggregators. Logs are often less protected than the database.

**Fix:** Pass a sanitized error object (name, code, message after redaction, request id) to the logger; keep stack traces in a debug-only path. Document that hosts must treat logs as sensitive.

---

## 76. Provider error bodies are read without a size limit

**Severity:** Low  
**Affected:** `@cred-kit/smtp`  
**Where:** `packages/smtp/src/lib/http.ts:154-198`

**Root problem:** `readProviderMessage` calls `response.text()` and only truncates the parsed message afterward. A malicious/compromised provider or a misconfigured gateway can return a very large body, consuming memory before truncation.

**Impact:** A large error response during an outage can increase memory pressure exactly when the service is already unhealthy. Low likelihood, but easy to bound.

**Fix:** Read the body with a size cap (for example 8 KB) or use a streaming reader with a limit, then truncate for the error message.

---

## 77. There is no request/correlation id in auth errors, audit events, or logs

**Severity:** Low  
**Affected:** `@cred-kit/express`, `@cred-kit/core`  
**Where:** `packages/express/src/helpers/api.helper.ts:11-31`; `packages/express/src/helpers/request.helper.ts:5-9`; `packages/core/src/types/audit.types.ts:17-25`

**Root problem:** Errors and audit events do not carry a request id, trace id, or session id (other than the user id). Correlating a user report with a log line, an audit event, and an e-mail provider request is manual.

**Impact:** Slower incident response and weaker forensic ability. In a security library, this is an operational maturity gap rather than an exploit.

**Fix:** Generate/accept a request id at the router boundary, include it in response envelopes, audit metadata, and log context, and propagate it to e-mail provider requests as an idempotency/correlation key.

---

## 78. The adapter interfaces have no capability flags or optional-method detection

**Severity:** Low  
**Affected:** `@cred-kit/core`, `@cred-kit/express`  
**Where:** `packages/core/src/types/deps.types.ts:40-92`; `packages/express/src/config.ts:303-323`

**Root problem:** The package assumes every adapter supports every operation and every semantic (atomic update, transactions, TTL, deleteMany, audit). There is no way for an adapter to declare "I support CAS but not transactions" or "I do not support audit pagination." The startup check only verifies method presence.

**Impact:** Integrators discover missing capabilities at runtime (often in production) rather than at startup. The package cannot choose a safe fallback or give a precise error. This is the adapter-quality gap behind several higher findings.

**Fix:** Add required capability metadata (for example `supportsAtomicCompareAndSet`, `supportsTransactions`, `supportsAudit`, `supportsTtl`) and validate it during startup. Document which capabilities each official adapter provides.

---

# What is genuinely good (keep it)

A credible audit must also say what not to break:

- Refresh-token storage as `lookupId.secret`, with only the secret bcrypt-hashed and a random lookup id, is a solid design.
- The Mongo `findOneAndUpdate` claim is a real atomic compare-and-set, and reuse detection deletes the family. The concurrency re-check is thoughtful.
- Verification/reset tokens are single-use and consumed atomically with conditional updates; expiry is checked in the same filter.
- CSRF comparison uses `crypto.timingSafeEqual` with a length check, and the token is generated with 32 random bytes.
- Cookies are `httpOnly` by default, refresh cookies are AES-256-GCM encrypted, and `sameSite: none` is rejected without `secure`.
- OAuth uses random 32-byte state, httpOnly state cookies, provider-verified e-mail for linking, and selects only verified GitHub e-mails.
- SMTP defaults to `requireTLS`, TLS 1.2, timeouts, pooled connections, and disabled file/URL access; Resend uses timeouts, bounded retries, jitter, `Retry-After`, idempotency keys, and API-key redaction.
- Profile responses use an explicit allowlist; password comparison and hashing use bcrypt; refresh/reset/verification tokens are not stored in plaintext.
- Error responses for unexpected errors are generic, body-parser errors are mapped to JSON, and OAuth provider errors are not exposed to the client.

---

# Suggested fix order (roadmap)

1. **Stop the disclosure and account-takeover paths:** 01, 02, 03, 04, 05, 11, 13, 14.
2. **Make sessions actually revocable and logout usable:** 06, 07, 15, 16, 20, 22, 23, 36.
3. **Make registration recoverable:** 09, 10, 38, 42, 43, 49.
4. **Make adapters safe for third parties:** 08, 24, 25, 26, 27, 29, 63, 78.
5. **Make production config fail closed:** 17, 18, 19, 21, 30, 31, 32, 33, 34, 35.
6. **Operational maturity:** 39–62, then the low items.

A reasonable release gate is: all Critical and High findings closed, plus adversarial tests (71) for each. Medium findings can be scheduled, but 39, 40, 41, 47, 50, and 57 should ship with the first production release because they affect secrets, privacy, or audit integrity.

---

# Appendix: quick checklist for integrators (interim mitigations)

Until the package fixes these, a host can reduce risk by:

- Putting an origin-checking reverse proxy/middleware in front of `/auth/login`, `/auth/register`, `/auth/refresh`, and all `/profile` routes.
- Adding `Cache-Control: no-store` and `Referrer-Policy: no-referrer` at the proxy for auth responses.
- Setting `cookies.secure: true`, `sameSite` appropriate to the deployment, and never setting `cookies.domain` in multi-tenant environments.
- Serving only over HTTPS and rejecting HTTP `Origin` headers.
- Setting a shared rate-limit store and a stricter per-IP limit at the proxy.
- Using a unique high-entropy `jwtSecret`, rotating it deliberately, and never sharing it with another service.
- Replacing the default health check with a real Mongo/e-mail readiness check.
- Running a background job to delete unverified accounts older than 24–48 hours and expired reset/verification fields.
- Not relying on `isVerified` for authorization until 02/03 are fixed.
- Treating access tokens as valid until expiry even after password reset; force re-login by rotating the JWT secret or adding a revocation check until 07 is fixed.
- Monitoring `EMAIL_SEND_FAILED`, `USER_DELETION_FAILED`, audit write failures, and OAuth callback errors as security/availability signals.

---

*End of audit. The numbering is stable for issue tracking; file/line references are against the working tree audited on 2026-12-12.*
