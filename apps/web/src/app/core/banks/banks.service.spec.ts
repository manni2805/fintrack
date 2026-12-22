import { TestBed } from '@angular/core/testing';
import { ErrorCode } from '@fintrack/shared';
import { bankInfo, bankList, banksUrl, imageFile, logoUrl } from '../../../testing/banks';
import {
  PRIVATE_ID,
  SHARED_ID,
  answerSwitch,
  privateSummary,
  sharedSummary,
  withHouseholds,
} from '../../../testing/households';
import {
  answerCsrf,
  failWith,
  http,
  me,
  provideTestApp,
  settle,
  startSession,
} from '../../../testing/test-app';
import { SessionService } from '../auth/session.service';
import { HouseholdsService } from '../households/households.service';
import { Connectivity } from '../network/connectivity';
import { BanksService } from './banks.service';

const HOUSEHOLDS = [privateSummary(), sharedSummary()];
const PUT = { method: 'PUT', url: logoUrl('ing') };
const DELETE = { method: 'DELETE', url: logoUrl('ing') };

describe('BanksService', () => {
  beforeEach(() =>
    TestBed.configureTestingModule({ providers: provideTestApp({ banks: 'backend' }) }),
  );
  afterEach(() => http().verify());

  /** As a page that shows banks does: it only injects the service. */
  async function start(logos: Parameters<typeof bankList>[0] = {}) {
    await startSession({}, withHouseholds(me({}, 'en'), HOUSEHOLDS, PRIVATE_ID));
    const banks = TestBed.inject(BanksService);
    TestBed.tick();
    http().expectOne(banksUrl()).flush(bankList(logos));
    await settle();
    return banks;
  }

  it('reads the banks once and knows the address of each own logo', async () => {
    const banks = await start({ ing: 'v1' });
    expect(banks.logoOf('ing')).toBe(`${logoUrl('ing')}?v=v1`);
    expect(banks.logoOf('dkb')).toBeUndefined();
    // Entered as a name.
    expect(banks.logoOf(null)).toBeUndefined();
    TestBed.inject(BanksService);
    TestBed.tick();
    http().expectNone(banksUrl());
  });

  it('has no logos without an answer, and nothing else happens', async () => {
    await startSession({}, me({}, 'en'));
    const banks = TestBed.inject(BanksService);
    TestBed.tick();
    failWith(banksUrl(), 500, ErrorCode.INTERNAL_ERROR);
    await settle();
    expect(banks.logoOf('ing')).toBeUndefined();
    expect(banks.error()?.status).toBe(500);
  });

  it('has no logos of the household before after a switch', async () => {
    const banks = await start({ ing: 'v1' });
    const switched = TestBed.inject(HouseholdsService).switchTo(SHARED_ID);
    await answerCsrf();
    await answerSwitch(withHouseholds(me({}, 'en'), HOUSEHOLDS, SHARED_ID));
    await switched;
    TestBed.tick();
    expect(banks.logoOf('ing')).toBeUndefined();
    http()
      .expectOne(banksUrl(SHARED_ID))
      .flush(bankList({ ing: 'v2' }));
    await settle();
    expect(banks.logoOf('ing')).toBe(`${logoUrl('ing', SHARED_ID)}?v=v2`);
  });

  it('shows initials while FinTrack cannot be reached, and reads again afterwards', async () => {
    const banks = await start({ ing: 'v1' });
    const connectivity = TestBed.inject(Connectivity);
    connectivity.lost();
    expect(banks.logoOf('ing')).toBeUndefined();
    connectivity.reached();
    http()
      .expectOne(banksUrl())
      .flush(bankList({ ing: 'v2' }));
    await settle();
    expect(banks.logoOf('ing')).toBe(`${logoUrl('ing')}?v=v2`);
  });

  it('forgets everything when the session ends', async () => {
    const banks = await start({ ing: 'v1' });
    const signedOut = TestBed.inject(SessionService).signOut();
    await answerCsrf();
    http().expectOne('/api/auth/logout').flush(null, { status: 204, statusText: 'No Content' });
    await signedOut;
    expect(banks.logoOf('ing')).toBeUndefined();
    expect(banks.list()).toBeNull();
  });

  it.each([
    ['image/webp', 'image/webp'],
    // The API would read these as something else than a file.
    ['application/json', 'application/octet-stream'],
    ['', 'application/octet-stream'],
  ])('uploads a file of the type %j as it is, as %s', async (type, sent) => {
    const banks = await start();
    const file = imageFile(100, type);
    const uploaded = banks.upload(PRIVATE_ID, 'ing', file);
    await answerCsrf();
    const put = http().expectOne(PUT);
    expect(put.request.body).toBe(file);
    expect(put.request.headers.get('Content-Type')).toBe(sent);
    put.flush(bankInfo('ing', 'v1'));
    await uploaded;
    expect(banks.logoOf('ing')).toBe(`${logoUrl('ing')}?v=v1`);
    expect(banks.logoOf('dkb')).toBeUndefined();
  });

  it('removes a logo', async () => {
    const banks = await start({ ing: 'v1', dkb: 'v1' });
    const removed = banks.remove(PRIVATE_ID, 'ing');
    await answerCsrf();
    http().expectOne(DELETE).flush(null, { status: 204, statusText: 'No Content' });
    await removed;
    expect(banks.logoOf('ing')).toBeUndefined();
    expect(banks.logoOf('dkb')).toBeDefined();
  });

  describe('after a lost answer', () => {
    const lose = async (request: { method: string; url: string }) => {
      await answerCsrf();
      http().expectOne(request).error(new ProgressEvent('error'));
      await settle();
    };

    it('takes an upload for done if there is a new logo', async () => {
      const banks = await start({ ing: 'v1' });
      const uploaded = banks.upload(PRIVATE_ID, 'ing', imageFile());
      await lose(PUT);
      http()
        .expectOne(banksUrl())
        .flush(bankList({ ing: 'v2' }));
      await expect(uploaded).resolves.toBeUndefined();
      expect(banks.logoOf('ing')).toBe(`${logoUrl('ing')}?v=v2`);
    });

    it('fails if the logo is still the one before', async () => {
      const banks = await start({ ing: 'v1' });
      const uploaded = banks.upload(PRIVATE_ID, 'ing', imageFile());
      const failed = expect(uploaded).rejects.toMatchObject({ status: 0 });
      await lose(PUT);
      http()
        .expectOne(banksUrl())
        .flush(bankList({ ing: 'v1' }));
      await failed;
    });

    it('fails if the banks cannot be read either', async () => {
      const banks = await start({ ing: 'v1' });
      const removed = banks.remove(PRIVATE_ID, 'ing');
      const failed = expect(removed).rejects.toMatchObject({ status: 0 });
      await lose(DELETE);
      http().expectOne(banksUrl()).error(new ProgressEvent('error'));
      await failed;
    });

    it('takes a removal for done if there is no logo', async () => {
      const banks = await start({ ing: 'v1' });
      const removed = banks.remove(PRIVATE_ID, 'ing');
      await lose(DELETE);
      http().expectOne(banksUrl()).flush(bankList());
      await expect(removed).resolves.toBeUndefined();
    });
  });

  it('does not ask again after a refusal, which says that nothing has changed', async () => {
    const banks = await start({ ing: 'v1' });
    const uploaded = banks.upload(PRIVATE_ID, 'ing', imageFile());
    const failed = expect(uploaded).rejects.toMatchObject({ code: ErrorCode.IMAGE_BUSY });
    await answerCsrf();
    failWith(PUT, 503, ErrorCode.IMAGE_BUSY);
    await failed;
    http().expectNone(banksUrl());
  });
});
