import { type APIRequestContext, type APIResponse, request } from '@playwright/test';
import { randomInt } from 'node:crypto';
import { clientId } from '../../apps/web/src/app/core/client-id.ts';
import { environment } from './environment.ts';

export type StorageState = Awaited<ReturnType<APIRequestContext['storageState']>>;

export interface Named {
  id: string;
  name: string;
}

export const SIGNED_OUT: StorageState = { cookies: [], origins: [] };

/** An address for `X-Forwarded-For` from the range for tests (RFC 2544), see tools/e2e-proxy.mjs. */
export const clientAddress = () => `198.18.${randomInt(256)}.${randomInt(1, 255)}`;

/** Today in the time zone of the app, `YYYY-MM-DD`. */
export const today = () =>
  new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' }).format(new Date());

/** The public API with the session of one user. It only prepares data; the tests look at the UI. */
export class Api {
  private csrf: string | null = null;

  private constructor(private readonly http: APIRequestContext) {}

  /** `SIGNED_OUT` has to be said: the default would be the session of the running test. */
  static async open(storageState: StorageState): Promise<Api> {
    return new Api(
      await request.newContext({
        baseURL: environment().baseUrl,
        extraHTTPHeaders: { 'X-Forwarded-For': clientAddress() },
        storageState,
      }),
    );
  }

  close = () => this.http.dispose();
  state = () => this.http.storageState();

  async send<T>(method: 'POST' | 'PATCH' | 'PUT' | 'DELETE', path: string, data?: object) {
    this.csrf ??= await this.readToken();
    const response = await this.http.fetch(`/api${path}`, {
      method,
      headers: { 'X-CSRF-Token': this.csrf, Origin: environment().baseUrl },
      ...(data && { data }),
    });
    return answer<T>(response, `${method} ${path}`);
  }

  /** The status of a read, for a test of what is refused. */
  status = async (path: string) => (await this.http.get(`/api${path}`)).status();

  /** Signs up through an invitation link of a household and stays signed in. */
  async register(link: string, person: { name: string; email: string; password: string }) {
    const invitationToken = new URLSearchParams(new URL(link).hash.slice(1)).get('token');
    await this.send('POST', '/auth/register', { ...person, language: 'en', invitationToken });
    this.csrf = null; // the session is a new one
  }

  /** A new shared household; it becomes the active one of the user. */
  household = (name: string) => this.send<Named>('POST', '/households', { name });

  /** The link of a new invitation. */
  async invite(householdId: string, canEdit: boolean): Promise<string> {
    const path = `/households/${householdId}/invitations`;
    return (await this.send<{ link: string }>('POST', path, { canEdit })).link;
  }

  account(householdId: string, name: string, balanceCents: number, bankKey?: string) {
    const body = { id: clientId(new Date()), name, type: 'savings', balanceCents, bankKey };
    return this.send<Named>('POST', `/households/${householdId}/accounts`, body);
  }

  goal(householdId: string, name: string, accountId: string, targetCents: number) {
    const body = { id: clientId(new Date()), name, icon: 'plane', accountId, targetCents };
    return this.send<Named>('POST', `/households/${householdId}/goals`, body);
  }

  async booking(householdId: string, goalId: string, type: 'in' | 'out', amountCents: number) {
    const body = { id: clientId(new Date()), goalId, type, amountCents, bookingDate: today() };
    await this.send('POST', `/households/${householdId}/bookings`, body);
    return body.id;
  }

  private async readToken(): Promise<string> {
    const response = await this.http.get('/api/auth/csrf');
    const { csrfToken } = await answer<{ csrfToken: string }>(response, 'GET /auth/csrf');
    return csrfToken;
  }
}

/** The body of a successful answer; otherwise an error without anything that was sent. */
async function answer<T>(response: APIResponse, what: string): Promise<T> {
  if (response.ok()) return (response.status() === 204 ? undefined : await response.json()) as T;
  const { code } = (await response.json().catch(() => ({}))) as { code?: string };
  throw new Error(`${what} answered ${response.status()} ${code ?? ''}`);
}
