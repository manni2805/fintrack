# 12 Glossary

| Term (English)                             | German                      | Meaning                                                                                      |
| ------------------------------------------ | --------------------------- | -------------------------------------------------------------------------------------------- |
| Household                                  | Haushalt                    | The tenant: owns accounts, goals, exemption data. Every user has a private household.        |
| Private household                          | Privater Haushalt           | Created on sign-up, only for its user, cannot be shared or deleted.                          |
| Manager (UI) / admin (DB)                  | Verwalter                   | Household role with every permission.                                                        |
| Member                                     | Mitglied                    | Household role; with `can_edit` ("Can edit") or view only.                                   |
| Instance admin                             | Instanz-Admin               | The user created during setup; manages the instance (reset links, app invitations).          |
| Savings goal                               | Sparziel                    | Target amount, optional due date and repetition.                                             |
| Cycle                                      | Durchlauf                   | One round of a repeating goal; ends with the payout.                                         |
| Savings rate                               | Sparrate                    | A recurring automatic deposit into a goal (not an interest rate).                            |
| Transaction (UI) / booking (code, DB, API) | Buchung                     | A deposit or withdrawal of a goal. The table is `booking`.                                   |
| Account                                    | Konto                       | A manually maintained account with a balance; no online banking.                             |
| Tax exemption order                        | Freistellungsauftrag        | Instruction to a bank not to withhold capital-gains tax up to an amount.                     |
| Saver's allowance                          | Sparer-Pauschbetrag         | €1,000 per person, €2,000 for joint assessment (2023 on); per year in `exemption_allowance`. |
| Single / joint assessment                  | Einzel-/Zusammenveranlagung | Whether one person or a couple holds an exemption year.                                      |
| Person                                     | Person                      | Holder of an exemption; may be linked to a user or have no account (E2).                     |
| Usage                                      | Nutzung                     | Interest or dividends credited against an order.                                             |
| Pane candidate                             | –                           | Something FinTrack needs that Pane lacks; reported to the owner instead of rebuilt.          |
| FinTrack-own                               | –                           | A building block that stays in FinTrack because it is app-specific.                          |
| Registration mode                          | Registrierungsmodus         | `open`, `invite` or `closed`: who may create an account.                                     |
