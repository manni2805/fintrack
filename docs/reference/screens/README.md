# Screen descriptions

One description per page, sheet and dialog of FinTrack. Imported on 2026-12-08 from the groundwork of 30 Nov 2026, which was captured from the React prototype “FinTrack – Referenz v1” and its screen catalogue (both private, not part of the repository; numbers as in the catalogue), and corrected with the review of 7 Dec 2026, decisions E1–E6 and the alignment with the published Pane package.

Read [`_foundations.md`](_foundations.md) and [`states.md`](states.md) first, then the individual page. If they conflict: `CLAUDE.md` and the ADRs → the published Pane package `@manni2805/pane` 0.3.0 (brand book and component docs) → this description → the prototype.

- **Pane components** name the real API of Pane 0.3.0 (`pn-…` elements, `button[pnButton]`, the services `PnSheet`, `PnDialog`, `PnToast`, `PnI18n`).
- **FinTrack-own** marks building blocks that stay in FinTrack; **Pane candidate** marks something Pane lacks – reported to the owner, never rebuilt silently.
- **E2: approved on 2026-12-18** marks the tax exemption pages ([ADR 0027](../../adr/0027-tax-exemption-screens-and-first-scope.md)): “first version” or “comes after the first version”.
- The section “Elements in the prototype” was captured automatically from the English prototype (demo data, phone 390 px). It is for comparison, not a specification; the demo person is anonymised. Quoted UI texts are the English wording; the German wording lives in the Transloco file `de.json`.

| No.     | Page                      | File                                                                 |
| ------- | ------------------------- | -------------------------------------------------------------------- |
| A00     | Instance setup            | [A00-instance-setup.md](A00-instance-setup.md)                       |
| A01     | Welcome                   | [A01-welcome.md](A01-welcome.md)                                     |
| A02     | Sign up                   | [A02-sign-up.md](A02-sign-up.md)                                     |
| A03     | Sign in                   | [A03-sign-in.md](A03-sign-in.md)                                     |
| A04     | Forgot password           | [A04-forgot-password.md](A04-forgot-password.md)                     |
| A05     | Accept invitation         | [A05-accept-invitation.md](A05-accept-invitation.md)                 |
| A06     | Enter code                | [A06-enter-code.md](A06-enter-code.md)                               |
| A07     | Required two-factor setup | [A07-required-two-factor-setup.md](A07-required-two-factor-setup.md) |
| A08     | You are the administrator | [A08-you-are-the-administrator.md](A08-you-are-the-administrator.md) |
| S01     | Overview                  | [S01-overview.md](S01-overview.md)                                   |
| S02     | Savings goals             | [S02-savings-goals.md](S02-savings-goals.md)                         |
| S03     | Savings goal detail       | [S03-savings-goal-detail.md](S03-savings-goal-detail.md)             |
| S04     | Savings goal transactions | [S04-savings-goal-transactions.md](S04-savings-goal-transactions.md) |
| S05     | Transaction               | [S05-transaction.md](S05-transaction.md)                             |
| S06     | Accounts                  | [S06-accounts.md](S06-accounts.md)                                   |
| S07     | Account detail            | [S07-account-detail.md](S07-account-detail.md)                       |
| S08     | All transactions          | [S08-all-transactions.md](S08-all-transactions.md)                   |
| S09     | Tax exemption             | [S09-tax-exemption.md](S09-tax-exemption.md)                         |
| S10     | Exemption order           | [S10-exemption-order.md](S10-exemption-order.md)                     |
| S11     | Annual review             | [S11-annual-review.md](S11-annual-review.md)                         |
| S12     | Usage                     | [S12-usage.md](S12-usage.md)                                         |
| S13     | Household                 | [S13-household.md](S13-household.md)                                 |
| S14     | More                      | [S14-more.md](S14-more.md)                                           |
| S15     | Profile                   | [S15-profile.md](S15-profile.md)                                     |
| S16     | Settings                  | [S16-settings.md](S16-settings.md)                                   |
| S17     | Banks & logos             | [S17-banks-and-logos.md](S17-banks-and-logos.md)                     |
| S18     | Notifications             | [S18-notifications.md](S18-notifications.md)                         |
| S19     | Notification settings     | [S19-notification-settings.md](S19-notification-settings.md)         |
| S30     | Administration            | [S30-administration.md](S30-administration.md)                       |
| S31     | Users                     | [S31-users.md](S31-users.md)                                         |
| S32     | User                      | [S32-user.md](S32-user.md)                                           |
| S33     | Sign-up                   | [S33-sign-up.md](S33-sign-up.md)                                     |
| S34     | Status                    | [S34-status.md](S34-status.md)                                       |
| S35     | Log                       | [S35-log.md](S35-log.md)                                             |
| B01     | Create savings goal       | [B01-create-savings-goal.md](B01-create-savings-goal.md)             |
| B02     | Edit savings goal         | [B02-edit-savings-goal.md](B02-edit-savings-goal.md)                 |
| B03     | Deposit (choose goal)     | [B03-deposit-choose-goal.md](B03-deposit-choose-goal.md)             |
| B04     | Withdraw from goal        | [B04-withdraw-from-goal.md](B04-withdraw-from-goal.md)               |
| B05     | Edit transaction          | [B05-edit-transaction.md](B05-edit-transaction.md)                   |
| B06     | Add savings rate          | [B06-add-savings-rate.md](B06-add-savings-rate.md)                   |
| B07     | Edit savings rate         | [B07-edit-savings-rate.md](B07-edit-savings-rate.md)                 |
| B08     | Goal reached              | [B08-goal-reached.md](B08-goal-reached.md)                           |
| B09     | Add account               | [B09-add-account.md](B09-add-account.md)                             |
| B10     | Change balance            | [B10-update-balance.md](B10-update-balance.md)                       |
| B11     | Export transactions       | [B11-export-transactions.md](B11-export-transactions.md)             |
| B12     | Add exemption order       | [B12-add-exemption-order.md](B12-add-exemption-order.md)             |
| B13     | Enter usage               | [B13-enter-usage.md](B13-enter-usage.md)                             |
| B14     | Edit usage                | [B14-edit-usage.md](B14-edit-usage.md)                               |
| B15     | Assessment                | [B15-assessment.md](B15-assessment.md)                               |
| B16     | Export annual report      | [B16-export-annual-report.md](B16-export-annual-report.md)           |
| B17     | Switch household          | [B17-switch-household.md](B17-switch-household.md)                   |
| B18     | Create household          | [B18-create-household.md](B18-create-household.md)                   |
| B19     | Rename household          | [B19-rename-household.md](B19-rename-household.md)                   |
| B20     | Invite person             | [B20-invite-person.md](B20-invite-person.md)                         |
| B21     | Invitation                | [B21-invitation.md](B21-invitation.md)                               |
| B22     | Member                    | [B22-member.md](B22-member.md)                                       |
| B23     | View (S01, S07, S09)      | [B23-view-overview.md](B23-view-overview.md)                         |
| B24     | Layout (overview)         | [B24-layout-overview.md](B24-layout-overview.md)                     |
| B25     | Change password           | [B25-change-password.md](B25-change-password.md)                     |
| B26     | Delete user account       | [B26-delete-account.md](B26-delete-account.md)                       |
| B27     | Bank logo                 | [B27-bank-logo.md](B27-bank-logo.md)                                 |
| B28     | Install app               | [B28-install-app.md](B28-install-app.md)                             |
| B29     | Set up two-factor sign-in | [B29-set-up-two-factor-sign-in.md](B29-set-up-two-factor-sign-in.md) |
| B30     | Two-factor sign-in        | [B30-two-factor-sign-in.md](B30-two-factor-sign-in.md)               |
| B32     | Add person                | [B32-add-person.md](B32-add-person.md)                               |
| B33     | Show in households        | [B33-show-in-households.md](B33-show-in-households.md)               |
| B34     | Account action            | [B34-account-action.md](B34-account-action.md)                       |
| B35     | Create invitation         | [B35-create-invitation.md](B35-create-invitation.md)                 |
| B36     | Open invitation           | [B36-open-invitation.md](B36-open-invitation.md)                     |
| B37     | Log entry                 | [B37-log-entry.md](B37-log-entry.md)                                 |
| B38     | Transfer administrator    | [B38-transfer-administrator.md](B38-transfer-administrator.md)       |
| B39     | Time zone                 | [B39-time-zone.md](B39-time-zone.md)                                 |
| D01     | Dialog: sign out          | [D01-dialog-sign-out.md](D01-dialog-sign-out.md)                     |
| D02     | Dialog: sign in again     | [D02-dialog-sign-in-again.md](D02-dialog-sign-in-again.md)           |
| Z01–Z13 | States                    | [states.md](states.md)                                               |

Not described: the prototype's B29 “Prototype switches” (prototype only; the number now belongs to two-factor sign-in). The carry-over sheet of S09 keeps the number B31 and comes after the first version of E2; it is not described yet.
