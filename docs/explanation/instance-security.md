# Security of a FinTrack instance

This page is for people who run FinTrack for themselves and others. It explains what FinTrack does for security, what it cannot do, and what is therefore up to you. The steps are in the [guides for self-hosters](../how-to/README.md#for-self-hosters), the exact values in the ADRs.

## What FinTrack does

**Passwords.** The database holds no passwords, only Argon2id hashes. A secret from outside the database goes into each of them, the pepper. Whoever steals only the database cannot even start guessing ([ADR 0012](../adr/0012-passwords-and-sessions.md)). There are no rules about special characters, only a minimum length of 12 and a list of common passwords, because long beats complicated.

**Second factor.** Everyone can turn on an authenticator app, and you can make it mandatory. Its secrets are encrypted in the database with a key made from the pepper ([ADR 0024](../adr/0024-mfa-for-local-sign-in.md)).

**Sessions.** A session ends after 14 days without use and after 30 days in any case. Its token is in a cookie that scripts cannot read, and only as a hash in the database. Everyone can end their other sessions.

**Guessing.** Attempts are limited per client address and per account. An account is never locked until an admin helps, because then anybody could lock others out on purpose. The cost: somebody with many addresses can slow down the sign-in of an account for up to an hour ([ADR 0020](../adr/0020-client-address-and-rate-limits.md)).

**Households.** Each request is checked for membership, and the database itself refuses links between two households. Two layers, so that one mistake is not enough. Data of others answers like data that does not exist ([ADR 0011](../adr/0011-household-permissions-and-isolation.md)).

**Browser.** Strict headers forbid foreign scripts and embedding in other pages ([ADR 0013](../adr/0013-csp-and-security-headers.md)).

**Containers.** They run without root and with a read-only file system, and the database has no way to the outside ([ADR 0022](../adr/0022-container-images-and-migrations.md)).

**Traces.** The logs contain no names, amounts, notes or client addresses ([ADR 0019](../adr/0019-structured-logging-without-personal-data.md)). Security events such as sign-ins are in a table of the database for 180 days, with the client address.

## What it does not do

- **It does not hide data from you.** Names, balances and notes are in the database unencrypted; only the application guards them. As the operator you can read everything. Your users should know that.
- **It does not end TLS.** Your reverse proxy does.
- **It does not update itself**, and it does not tell you about updates.
- **It does not make backups.**
- **It cannot reach a device that is offline.** What was opened there stays readable for up to 30 days ([why](offline-and-your-data.md#your-device-is-lost)).

## What is up to you

| Protect             | Why                                                                                                                                                                                                           |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The first minutes   | Whoever completes the setup first is the administrator. [Finish it](../how-to/self-hosting/install.md#6-finish-the-setup) before others can reach the address.                                                |
| The host            | Whoever can run commands in the `api` container can create reset links and invitations. Whoever can read the files has the secrets.                                                                           |
| The pepper          | Without it nobody can sign in with their password. In the wrong hands, together with the database, it makes guessing possible. [Keep a copy](../how-to/self-hosting/backup-and-restore.md), not only there.   |
| The backups         | They contain everything, so they need encryption and a second place. A backup from before an account was deleted still contains it.                                                                           |
| The reverse proxy   | It needs a valid certificate and must be the only way in. [`TRUSTED_PROXIES`](../how-to/self-hosting/configuration.md#reverse-proxy-and-client-address) must be right, or the limits count the wrong address. |
| Who gets an account | The default is by invitation only. [Open registration](../how-to/self-hosting/configuration.md#registration) on the internet lets strangers in; they see no foreign household, but use your server.           |
| Updates             | Security fixes come only with [updates](../how-to/self-hosting/update.md).                                                                                                                                    |
| The mail server     | Whoever reads the mail of a user can reset their password. The second factor still stands in the way.                                                                                                         |

If the instance can be reached from the internet, consider [making the second factor mandatory](../how-to/self-hosting/two-factor-sign-in.md#make-the-second-factor-mandatory). If only you and your family use it, a VPN in front of it is the strongest measure of all: what cannot be reached cannot be attacked.

## If something has happened

- **A user's password is known to somebody:** they [change it](../how-to/two-factor-sign-in.md#if-somebody-knows-your-password), which ends all their other sessions.
- **Somebody lost a device:** [these steps](offline-and-your-data.md#your-device-is-lost).
- **The pepper may be known:** [rotate it](../how-to/self-hosting/configuration.md#pepper-and-its-rotation).
- **You found a weakness in FinTrack:** report it [privately](../../SECURITY.md), not as an issue.
