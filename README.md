# FinTrack

FinTrack is a self-hostable, open-source app for saving: savings goals and savings rates, manually maintained accounts, tax exemption orders (Freistellungsaufträge) and households shared with other people. It runs in German and English.

FinTrack is the first app of a collection of self-hostable everyday apps and uses the [Pane](https://github.com/manni2805/pane) design system.

> **Status:** FinTrack runs, but it has no release yet; the first one will be 0.1.0. Until then you run the branch `develop`, which can break. There is no promise that an update works, so make backups. Versions `0.x` are not stable.

## What it can do today

- **Savings goals** with progress, deposits and withdrawals, and savings rates that book themselves
- **Accounts** that you maintain by hand, without online banking
- **Transactions** of all goals with filters, and an export as CSV or PDF
- **Tax exemption orders** for one person or a couple: what each bank may use, what it has used, and what is still free
- **Households**: invite people, and decide what they may see and change
- **Notifications** in the app, for example when a savings rate was booked
- **Sign-in** with a password and, if you want, an authenticator app; the admin can make it mandatory
- **An overview** whose sections everyone chooses for themselves
- **Administration** in the app: user accounts, invitations, the status of the instance and a log of sign-ins and changes
- **Reading without a connection** what you have opened before
- **German and English**, light and dark

New here? [Your first savings goal](docs/tutorials/getting-started.md) takes about ten minutes. Then: [share a household](docs/how-to/share-a-household.md), [manage tax exemption orders](docs/how-to/manage-tax-exemption.md).

## Run it yourself

FinTrack runs with Docker Compose on a Linux host, behind your own reverse proxy with TLS.

1. [Install FinTrack](docs/how-to/self-hosting/install.md)
2. [Back up and restore it](docs/how-to/self-hosting/backup-and-restore.md)
3. [Update it](docs/how-to/self-hosting/update.md)

More: [configuration](docs/how-to/self-hosting/configuration.md), [all guides](docs/how-to/README.md), [the whole documentation](docs/README.md).

## Contributing and support

- [Contributing guide](CONTRIBUTING.md) and [code of conduct](CODE_OF_CONDUCT.md)
- [Support](SUPPORT.md) – where to find answers and how to ask
- [Security policy](SECURITY.md) – report vulnerabilities privately, never in a public issue

Issues are public: never post real financial or personal data.

## License

GNU Affero General Public License v3.0 or later (`AGPL-3.0-or-later`) – see [LICENSE](LICENSE) and [NOTICE](NOTICE).

You may use, change and share FinTrack freely. If you distribute a modified version, or run one for other people over a network, you must make its source code available to them under the same license.
