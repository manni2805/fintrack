import { userSummary } from '../../../testing/admin';
import { findUsers, sortUsers } from './user-list';

const users = [
  userSummary({ name: 'Zoe', email: 'zoe@example.com' }),
  userSummary({ name: 'Önder', email: 'oe@example.com' }),
  userSummary({ name: 'Adam', email: 'adam@example.com', deactivated: true }),
  userSummary({ name: 'berta', email: 'b2@example.com' }),
  userSummary({ name: 'berta', email: 'b1@example.com' }),
  userSummary({ name: 'Paul', email: 'paul@example.com' }),
];
const emails = (list: typeof users) => list.map(({ email }) => email.split('@')[0]);

describe('the list of users', () => {
  it('has the active first, by name as the language sorts, then by address', () => {
    expect(emails(sortUsers(users, 'de-DE'))).toEqual(['b1', 'b2', 'oe', 'paul', 'zoe', 'adam']);
    // Swedish sorts ö after z.
    expect(emails(sortUsers(users, 'sv-SE'))).toEqual(['b1', 'b2', 'paul', 'zoe', 'oe', 'adam']);
    expect(users[0]?.name).toBe('Zoe');
  });

  it.each([
    ['ÖND', ['oe']],
    ['o\u0308nder', ['oe']],
    ['  BERTA ', ['b2', 'b1']],
    ['PAUL@', ['paul']],
    ['', ['zoe', 'oe', 'adam', 'b2', 'b1', 'paul']],
    ['nobody', []],
  ])('finds %j in name and address', (text, found) => {
    expect(emails(findUsers(users, text, 'de-DE'))).toEqual(found);
  });
});
