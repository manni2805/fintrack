import { randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AuditService } from '../../src/audit/audit.service.js';
import { controllerRoutes } from './routes.js';
import {
  type BrowserSession,
  type SeededUser,
  cookieHeader,
  createAppInvitation,
  createTestApp,
  createTestDatabase,
  makeAdministrator,
  seedAccount,
  seedBooking,
  seedGoal,
  seedHousehold,
  seedRate,
  seedUser,
  signIn,
  testConfig,
} from './support.js';

const USER_FIELDS = [
  'id',
  'name',
  'email',
  'createdAt',
  'lastSignInAt',
  'mfaEnabled',
  'isInstanceAdmin',
  'deactivated',
];

/**
 * Every field that a `GET` below `/api/admin` may have (ADR 0030, “Privacy”). A new one belongs here
 * only if it is in that section: nothing about the money of a person, and no name of a household.
 */
const ALLOWED_FIELDS: Readonly<Record<string, readonly string[]>> = {
  'GET /api/admin/audit-events': [
    'items',
    'nextCursor',
    'id',
    'occurredAt',
    'action',
    'subject',
    'actor',
    'name',
    'origin',
    'ip',
    'changes',
    'registrationMode',
    'householdInviteSignup',
    'from',
    'to',
  ],
  'GET /api/admin/invitations': ['id', 'note', 'email', 'createdAt', 'expiresAt'],
  'GET /api/admin/overview': [
    'users',
    'total',
    'deactivated',
    'registrationMode',
    'openInvitations',
    'notes',
    'clientAddress',
    'mailDisabled',
  ],
  'GET /api/admin/registration': ['registrationMode', 'householdInviteSignup'],
  'GET /api/admin/status': [
    'localMfa',
    'mail',
    'server',
    'sender',
    'appUrl',
    'clientAddress',
    'clientAddressIsGateway',
    'databaseSizeBytes',
    'lastRatesRunAt',
  ],
  'GET /api/admin/users': USER_FIELDS,
  'GET /api/admin/users/:userId': [
    ...USER_FIELDS,
    'signInMethod',
    'sessionCount',
    'householdCount',
  ],
};

const INVITED = 'invited@example.org';
/** What an answer that is not about the person has at least. */
const CONTENT: Readonly<Record<string, string>> = {
  'GET /api/admin/invitations': INVITED,
  'GET /api/admin/overview': 'openInvitations',
  'GET /api/admin/registration': 'registrationMode',
  'GET /api/admin/status': 'databaseSizeBytes',
};

/** What the person has in FinTrack; none of it may be in an answer. */
const SECRETS = {
  household: 'Wohngemeinschaft Seeblick',
  account: 'Tagesgeld Reserve',
  goal: 'Hochzeit im Mai',
  note: 'Bonus vom Chef',
  child: 'Kind Kunigunde',
  balance: 7_654_321,
  target: 1_234_567,
  booking: 345_678,
  rate: 45_679,
  order: 87_600,
};

/** Every key in a JSON value, at any depth. */
function fieldsOf(value: unknown): string[] {
  if (Array.isArray(value)) return value.flatMap(fieldsOf);
  if (typeof value !== 'object' || value === null) return [];
  return Object.entries(value).flatMap(([key, inner]) => [key, ...fieldsOf(inner)]);
}

describe('what the administrator sees of other people (ADR 0030)', () => {
  let app: NestExpressApplication;
  let server: App;
  let person: SeededUser;
  let session: BrowserSession;
  const ids: string[] = [];

  beforeAll(async () => {
    app = await createTestApp(testConfig(await createTestDatabase()));
    server = app.getHttpServer() as App;
    const dataSource = app.get(DataSource);
    const admin = await seedUser(app, { email: 'admin@example.org' });
    person = await seedUser(app, { email: 'person@example.org', name: 'Erika Musterfrau' });
    await makeAdministrator(dataSource, admin.id);
    session = await signIn(server, admin);
    await createAppInvitation(app, INVITED);
    // In the log, next to the events of the households below.
    await signIn(server, person);

    const household = await seedHousehold(app, {
      name: SECRETS.household,
      members: [{ userId: person.id, role: 'admin' }],
    });
    for (const householdId of [person.householdId, household]) {
      const account = await seedAccount(app, householdId, {
        name: SECRETS.account,
        ownerId: person.id,
        balanceCents: SECRETS.balance,
      });
      const goal = await seedGoal(app, householdId, account, {
        name: SECRETS.goal,
        targetCents: SECRETS.target,
      });
      const booking = await seedBooking(app, householdId, goal, {
        amountCents: SECRETS.booking,
        note: SECRETS.note,
      });
      const rate = await seedRate(app, householdId, goal, { amountCents: SECRETS.rate });
      ids.push(householdId, account, goal, booking, rate);
    }
    const [self, child, holder, year, order] = Array.from({ length: 5 }, () => randomUUID());
    await dataSource.transaction(async (manager) => {
      await manager.query(
        `INSERT INTO person (id, household_id, user_id, display_name, created_by, created_at)
         VALUES ($1, $3, $4, NULL, $4, now()), ($2, $3, NULL, $5, $4, now())`,
        [self, child, person.householdId, person.id, SECRETS.child],
      );
      await manager.query(
        `INSERT INTO exemption_holder (id, household_id, person_id, partner_person_id, created_by,
                                       created_at)
         VALUES ($1, $2, $3, $4, $5, now())`,
        [holder, person.householdId, self, child, person.id],
      );
      await manager.query(
        `INSERT INTO exemption_year (id, household_id, holder_id, tax_year, created_at)
         VALUES ($1, $2, $3, 2026, now())`,
        [year, person.householdId, holder],
      );
      await manager.query(
        `INSERT INTO exemption_year_person (household_id, exemption_year_id, person_id, tax_year)
         VALUES ($1, $2, $3, 2026), ($1, $2, $4, 2026)`,
        [person.householdId, year, self, child],
      );
      await manager.query(
        `INSERT INTO exemption_order (id, household_id, exemption_year_id, bank_key, amount_cents,
                                      created_at)
         VALUES ($1, $2, $3, 'ing', $4, now())`,
        [order, person.householdId, year, SECRETS.order],
      );
    });
    ids.push(...([self, child, holder, year, order] as string[]));
    const audit = app.get(AuditService);
    await audit.record({
      action: 'household.updated',
      actorUserId: person.id,
      householdId: household,
      target: { type: 'household', id: household },
    });
    await audit.record({
      action: 'exemption.shared',
      actorUserId: person.id,
      householdId: household,
      target: { type: 'exemption_holder', id: holder! },
    });
  });

  afterAll(async () => {
    await app.close();
  });

  const adminReads = () =>
    controllerRoutes(app)
      .map(({ name }) => name)
      .filter((name) => name.startsWith('GET /api/admin'))
      .sort();

  it('is decided for every GET of the administration', () => {
    expect(adminReads()).toEqual(Object.keys(ALLOWED_FIELDS).sort());
  });

  it.each(Object.keys(ALLOWED_FIELDS))('has nothing of their money: %s', async (route) => {
    const path = route.replace('GET ', '').replace(':userId', person.id);
    expect(path, 'a parameter this test does not know').not.toContain(':');
    const response = await request(server).get(path).set('Cookie', cookieHeader(session.token));
    expect(response.status).toBe(200);
    // Otherwise an empty answer would pass.
    expect(response.text).toContain(CONTENT[route] ?? person.id);
    const allowed = ALLOWED_FIELDS[route]!;
    expect(fieldsOf(response.body).filter((field) => !allowed.includes(field))).toEqual([]);
    for (const secret of [...Object.values(SECRETS), ...ids]) {
      expect(response.text).not.toContain(String(secret));
    }
  });
});
