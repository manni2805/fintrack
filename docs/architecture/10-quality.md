# 10 Quality requirements

The quality goals are in [section 1](01-goals.md#quality-goals). Scenarios that make them testable:

| #   | Quality       | Scenario                                                                                               | Expected result                                                                  |
| --- | ------------- | ------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------- |
| Q1  | Security      | A member of household A requests `GET /api/goals/:id` of a goal in household B.                        | 404 `NOT_FOUND`; the same for every endpoint (automated cross-household test).   |
| Q2  | Security      | A booking is created with a `goalId` of another household, bypassing the guard (direct SQL in a test). | The composite foreign key rejects the row.                                       |
| Q3  | Security      | The database is stolen.                                                                                | Passwords need the pepper; session, reset and invitation tokens are only hashes. |
| Q4  | Security      | An attacker injects `<script>` into a goal name.                                                       | Escaped by Angular; a missed case is blocked by the CSP.                         |
| Q5  | Privacy       | A second person signs in on a shared phone after the first one signed out or the session expired.      | No cached data of the first person is shown.                                     |
| Q6  | Correctness   | The savings-rate job runs twice for the same day, or after the server was down for three days.         | Each due date is booked exactly once; missed dates are caught up.                |
| Q7  | Correctness   | Amounts of 0.1 + 0.2 euros are summed.                                                                 | 30 cents, exactly.                                                               |
| Q8  | Usability     | The session expires while a deposit sheet is open; the user signs in again.                            | The deposit is saved once; the input was never written to device storage.        |
| Q9  | i18n          | The language is switched in Settings while offline.                                                    | All texts and formats switch immediately; Pane follows; nothing is sent later.   |
| Q10 | Self-hosting  | A fresh install without SMTP; a user forgot the password.                                              | The instance admin creates a one-time reset link in the app or by CLI.           |
| Q11 | Accessibility | Every screen in both languages at 320 px, keyboard only.                                               | Everything reachable, visible focus, one `h1`; axe without violations.           |
