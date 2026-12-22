# 0024 – MFA for local sign-in and a sign-in path open to OIDC

- Status: accepted
- Date: 2026-12-14
- Deciders: Owner (scope, policy variable, no "trust this device"), Claude Code (security details delegated by the owner)

## Context and problem statement

FinTrack holds financial data and is often reachable from the internet. Until now a password is all it takes to sign in. Some operators want a second factor, some want to demand it, and after v1 some want to sign in through their own identity provider (OIDC, for example Authentik), which brings its own second factor. How does FinTrack offer a second factor now without rebuilding the sign-in when OIDC arrives?

## Considered options

- Second factor: TOTP with recovery codes; passkeys (WebAuthn); codes by mail
- State between password and code: a session row that is not signed in; a signed token; a flag on a signed-in session that every endpoint must check
- Secret at rest: plain; encrypted with a key of its own; encrypted with a key derived from the pepper
- Who decides that it is mandatory: an environment variable; a stored instance setting; a per-household setting

## Decision outcome

**TOTP with single-use recovery codes**, a **pending sign-in** that fails closed, secrets encrypted with a key **derived from the pepper**, and the variable **`AUTH_LOCAL_MFA`**. TOTP works on every phone, without mail (which is optional, [ADR 0001](0001-optional-smtp-mail.md)) and without a third party. Passkeys stay possible later.

### One way to complete a sign-in

- `SignInCompletionService` completes every sign-in: password, sign-up, instance setup and the second factor. It decides the next step, ends the old session, starts the new one and writes the audit event in one transaction. No other code starts a signed-in session.
- `user_session.auth_method` records how the user signed in (`password`), `mfa_verified_at` when the second factor was checked.
- `POST /api/auth/login`, `POST /api/auth/register` and `POST /api/setup` answer `200 { "status": … }`: `signedIn`, `mfaRequired` or `mfaEnrolmentRequired` (before: `204`).
- An account may have **no password** (`password_hash`, `password_pepper_id` and `password_changed_at` are null together). Every attempt to sign in with a password then fails like a wrong password, with the same timing; a reset link is never created for it, and whatever asks for the current password refuses.

### The pending sign-in fails closed

- After a right password the browser gets a pre-session with `pending_user_id` and `pending_purpose` (`verify` or `enrol`). Its `user_id` is null, so every endpoint that needs a user answers `401` without knowing about MFA; only the endpoints below `/api/auth/mfa` read the pending columns. Database constraints keep a row from being signed in and pending at once.
- It lives 10 minutes, absolutely. One that waits for a code (`verify`) ends after 5 codes.
- A password reset or change, a change or reset of the second factor and "sign out everywhere" delete the pending sign-ins of the user as well.
- A password is checked without a lock, because Argon2 takes a while. Before a session or a pending sign-in starts, the user's row is locked and `password_changed_at` compared: if a reset or change committed in between, the sign-in is refused like a wrong password. Every change of an existing second factor does the same, and looks at its session again (since 2026-12-22, `IdentityProof`, [ADR 0030](0030-instance-administration.md#the-proof)).

### TOTP

- RFC 6238 with SHA-1, 6 digits, 30 seconds and a 160-bit secret – the values every authenticator app supports. Built on `node:crypto` and checked against the test vectors of the RFC; no dependency.
- The current step and one to either side are accepted. `last_step` moves forward in a conditional `UPDATE`, so a code works once, even for simultaneous requests, and an older one never works after a newer one.
- The secret is encrypted with AES-256-GCM. The key is derived from the pepper with HKDF-SHA256; user id and purpose are authenticated with it, so a value copied to another row does not decrypt. `pepper_id` records the pepper; during a rotation the previous one still decrypts, and the next right code encrypts again with the current one.
- Secret and recovery codes are shown once (`Cache-Control: no-store`), never again, and are masked in logs.
- The browser draws the QR code itself, so the secret reaches no other service. The library `qr` only computes the matrix: it has no dependencies, its npm package has a provenance attestation, and it is loaded on demand, outside the initial bundle.
- A new authenticator counts only after its first code. What nobody confirms within an hour is deleted.

### Recovery codes

- 10 codes of 80 random bits: 16 characters in groups of four, in Crockford's Base32 alphabet (digits and capital letters without I, L, O and U). People copy these codes from paper, so characters that are easily confused are left out. Case, spaces and dashes do not matter, and a typed O counts as 0, I and L as 1. The secret of the authenticator stays in the Base32 of RFC 4648, which the apps require.
- Only the SHA-256 of this canonical form (capital letters, no dashes) is stored: the codes are random, so a slow hash adds nothing. Each works once. New ones replace all old ones.
- A recovery code is accepted wherever a code proves the second factor, so someone without the phone can also replace the authenticator. It is not accepted as the first code of a new authenticator.

### Policy

- `AUTH_LOCAL_MFA` is `optional` (default) or `required`; any other value stops the start. It is read at every start and **not** stored in `instance_settings`: an operator who sets it must be able to rely on it, whatever the database says.
- With `required`, a user without a second factor can only set one up after the password, at sign-in, sign-up and instance setup alike. A session with `auth_method = 'password'` and no `mfa_verified_at` is not valid: the session lookup checks that on every request, so sessions from before the change end at once.
- It applies to the local sign-in only. An identity provider has its own policy.
- `MfaPolicyService` is the only reader. An admin page can add a stored value later; the variable then wins, and the page shows the value as fixed.

### Changes of the second factor

- Setting it up needs the current password. Turning it off, replacing the authenticator and new recovery codes need the current password **and** a code.
- Setting up and replacing start a new session and end every other one. The old authenticator works until the first code of the new one. Turning it off is refused while it is required.
- A password reset never removes the second factor and signs nobody in. Someone who lost phone and recovery codes asks the operator: `mfa-reset <email>` in the `api` container ([how-to](../how-to/self-hosting/two-factor-sign-in.md)).

### Limits

- Codes of the authenticator, per account, for the sign-in and the changes together and from every address: 5 in 15 minutes and 30 a day (from 0:00 UTC). Six digits can be guessed by someone who has the password, and a new pending sign-in is one request away. Everything that is not a recovery code by its form counts, also malformed input.
- Every code is counted before it is checked, so simultaneous requests cannot exceed a limit. A right code clears the 15 minutes, but of the day it gives back only itself, in the transaction that uses it: an owner who signs in often is not blocked, and their sign-ins do not give someone who knows the password 30 new tries.
- Recovery codes are exempt from both: 80 random bits cannot be guessed. So nobody can lock the owner out by using up the codes; the owner signs in with a recovery code and changes the password. What limits them: the client address and the pending sign-in, and for changes 20 in 15 minutes per account and address (a second layer: the current password, checked first, has the same limit per address).
- A new password clears none of these counters, neither a change nor a reset. Someone with access to the mailbox could otherwise renew the codes of the day with every reset link, and the second factor protects against exactly that person.
- The sign-in also allows 20 codes per client address in 15 minutes; the changes count per address with the current password they ask for.
- The counters of the password are cleared only when the sign-in is complete.
- Setting up is limited to 20 requests per account in 15 minutes instead of 5 codes. Guessing gains nothing there, because whoever confirms was just given the secret.
- The client address behind a proxy is the one of [ADR 0020](0020-client-address-and-rate-limits.md).

### Not offered

- **"Trust this device"** (owner decision): a second long-lived secret in the browser that skips the second factor. Sessions already last up to 30 days.
- A per-household policy: a session is not bound to one household.

### Prepared for OIDC, not built

OIDC after v1 only adds to this:

- a table `user_identity` (`user_id`, `issuer`, `subject`, unique on issuer and subject) – an identity is found by these two, never by the e-mail address;
- a value `oidc` for `auth_method`; the session rule above then does not apply to such sessions;
- variables `AUTH_OIDC_*` for the provider and `AUTH_LOCAL_ENABLED` to switch the local sign-in off;
- an account without a password, which the schema and the rules above already allow.

None of these exists yet.

### Consequences

- Good: a stolen password alone no longer opens an account with a second factor, and a stolen database contains no usable secret without the pepper.
- Good: a forgotten check cannot open an endpoint to a half-finished sign-in.
- Bad: the pepper now also protects the authenticator secrets. A lost pepper makes them unreadable; recovery codes still work.
- Bad: after a pepper rotation, a user who did not sign in with the authenticator while the previous pepper was configured needs a recovery code or `mfa-reset`. The API logs at the start how many users that concerns.
- Bad: someone who knows the password can block the authenticator of the owner for up to a day; recovery codes are not affected ([arc42 §11](../architecture/11-risks.md)).
- Bad: with `required`, whoever has the password of an account without a second factor can set up theirs first; `mfa-reset` and a new password undo that.

## More information

- Runtime: [sign-in with a second factor](../architecture/06-runtime.md#sign-in-with-a-second-factor), API: [second factor](../reference/api.md#second-factor), data model: [user_totp](../reference/data-model.md#user_totp)
- Web screens: [A06](../reference/screens/A06-enter-code.md), [A07](../reference/screens/A07-required-two-factor-setup.md), [B29](../reference/screens/B29-set-up-two-factor-sign-in.md), [B30](../reference/screens/B30-two-factor-sign-in.md), [D02](../reference/screens/D02-dialog-sign-in-again.md)
- Follow-ups: a mail when the second factor changes, a stored policy with an admin page, OIDC
- RFC 6238 (TOTP), RFC 4226 (HOTP), RFC 5869 (HKDF), OWASP ASVS 5.0 chapter on authentication
