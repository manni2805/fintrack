import { ErrorCode } from '@fintrack/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type Authenticator, enrolAuthenticator } from './mfa-support.js';
import {
  type BrowserSession,
  type SeededUser,
  TestClock,
  createTestApp,
  createTestDatabase,
  fetchCsrf,
  seedUser,
  sessionCookieOf,
  testConfig,
  withSession,
} from './support.js';

const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;
const RENEW = '/api/me/mfa/recovery-codes';

let ipCounter = 0;
const clientIp = () => `198.51.${Math.floor(++ipCounter / 250)}.${(ipCounter % 250) + 1}`;

interface Person {
  user: SeededUser;
  authenticator: Authenticator;
}

describe('limits of the codes of an account (ADR 0024)', () => {
  const clock = new TestClock(new Date('2026-12-14T00:00:00.000Z'));
  let app: NestExpressApplication;
  let server: App;
  let userCounter = 0;

  beforeAll(async () => {
    app = await createTestApp(testConfig(await createTestDatabase()), [], { clock });
    server = app.getHttpServer() as App;
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    // Every test starts with a new day, so that no window ends by surprise.
    clock.advance(DAY - (clock.now().getTime() % DAY));
  });

  const newUser = async (): Promise<Person> => {
    const user = await seedUser(app, { email: `limits-${++userCounter}@example.org` });
    return { user, authenticator: await enrolAuthenticator(app, clock, user) };
  };

  const pendingSignIn = async (user: SeededUser): Promise<BrowserSession> => {
    const ip = clientIp();
    const pre = await fetchCsrf(server, { ip });
    const response = await request(server)
      .post('/api/auth/login')
      .set(withSession(pre, ip))
      .send({ email: user.email, password: user.password });
    expect(response.body).toEqual({ status: 'mfaRequired' });
    return fetchCsrf(server, { token: sessionCookieOf(response) });
  };

  const verify = (session: BrowserSession, code: string, ip = clientIp()) =>
    request(server).post('/api/auth/mfa/verify').set(withSession(session, ip)).send({ code });

  const signInWith = async ({ user }: Person, code: string) =>
    verify(await pendingSignIn(user), code);

  /** A browser that completed the sign-in with this code. */
  const signedIn = async (person: Person, code: string): Promise<BrowserSession> => {
    const response = await signInWith(person, code);
    expect(response.status).toBe(200);
    return fetchCsrf(server, { token: sessionCookieOf(response) });
  };

  const change = (path: string, session: BrowserSession, body: object, ip = clientIp()) =>
    request(server).post(path).set(withSession(session, ip)).send(body);

  /** Wrong codes as an attacker with the password sends them: five, then the next quarter hour. */
  const wrongCodes = async ({ user, authenticator }: Person, count: number) => {
    for (let sent = 0; sent < count; sent += 5) {
      const pending = await pendingSignIn(user);
      for (let attempt = sent; attempt < Math.min(sent + 5, count); attempt += 1) {
        expect((await verify(pending, authenticator.wrongCode())).status).toBe(400);
      }
      clock.advance(15 * MINUTE);
    }
  };

  const expectLimited = (response: request.Response) => {
    expect(response.status).toBe(429);
    expect(response.body).toMatchObject({ code: ErrorCode.RATE_LIMITED });
  };

  describe('30 codes of the authenticator a day', () => {
    it('refuses the right code after 30 wrong ones, until the next day', async () => {
      const person = await newUser();
      await wrongCodes(person, 30);
      const limited = await signInWith(person, person.authenticator.code());
      expectLimited(limited);
      const untilMidnight = (DAY - (clock.now().getTime() % DAY)) / 1000;
      expect(Number(limited.headers['retry-after'])).toBe(untilMidnight);

      const other = await newUser();
      expect((await signInWith(other, other.authenticator.code())).status).toBe(200);

      clock.advance(DAY - (clock.now().getTime() % DAY));
      expect((await signInWith(person, person.authenticator.code())).status).toBe(200);
    });

    it('is not renewed by a right code in between', async () => {
      const person = await newUser();
      await wrongCodes(person, 25);
      expect((await signInWith(person, person.authenticator.code())).status).toBe(200);
      await wrongCodes(person, 5);
      expectLimited(await signInWith(person, person.authenticator.code()));
    });

    it('is not used up by right codes', async () => {
      const person = await newUser();
      for (let round = 0; round < 35; round += 1) {
        expect((await signInWith(person, person.authenticator.code())).status).toBe(200);
        clock.advance(30 * 1000);
      }
      await wrongCodes(person, 30);
      expectLimited(await signInWith(person, person.authenticator.code()));
    });

    it('is not used up by requests that the limit of 15 minutes refuses', async () => {
      const person = await newUser();
      const { user, authenticator } = person;
      const pending = await pendingSignIn(user);
      for (let attempt = 0; attempt < 5; attempt += 1) {
        await verify(pending, authenticator.wrongCode());
      }
      const another = await pendingSignIn(user);
      for (let attempt = 0; attempt < 30; attempt += 1) {
        expectLimited(await verify(another, authenticator.wrongCode()));
      }
      clock.advance(15 * MINUTE);
      expect((await signInWith(person, authenticator.code())).status).toBe(200);
    });

    it('holds for simultaneous requests', async () => {
      const person = await newUser();
      await wrongCodes(person, 28);
      const pending = await Promise.all([1, 2, 3, 4, 5].map(() => pendingSignIn(person.user)));
      const responses = await Promise.all(
        pending.map((session) => verify(session, person.authenticator.wrongCode())),
      );
      expect(responses.map((response) => response.status).sort()).toEqual([
        400, 400, 429, 429, 429,
      ]);
    });

    it('counts the codes of changes in the profile, too', async () => {
      const person = await newUser();
      const { user, authenticator } = person;
      const session = await signedIn(person, authenticator.recoveryCodes[0]!);
      await wrongCodes(person, 25);
      const body = { currentPassword: user.password };
      for (let attempt = 0; attempt < 5; attempt += 1) {
        const response = await change(RENEW, session, { ...body, code: authenticator.wrongCode() });
        expect(response.status).toBe(400);
      }
      clock.advance(15 * MINUTE);
      expectLimited(await change(RENEW, session, { ...body, code: authenticator.code() }));
      expectLimited(await signInWith(person, authenticator.code()));
    });

    it('is not used up by right codes of changes in the profile', async () => {
      const person = await newUser();
      const { user, authenticator } = person;
      const session = await signedIn(person, authenticator.recoveryCodes[0]!);
      await wrongCodes(person, 29);
      const body = { currentPassword: user.password, code: authenticator.code() };
      expect((await change(RENEW, session, body)).status).toBe(200);
      await wrongCodes(person, 1);
      expectLimited(await signInWith(person, authenticator.code()));
    });
  });
});
