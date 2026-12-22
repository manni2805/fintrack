import { TestBed } from '@angular/core/testing';
import { banksUrl } from '../../../testing/banks';
import { provideTestApp } from '../../../testing/test-app';
import { DataAge } from './data-age';

const ACCOUNTS = '/api/households/22222222-2222-4222-8222-222222222222/accounts';

describe('the age of the data on a page', () => {
  beforeEach(() => TestBed.configureTestingModule({ providers: provideTestApp() }));

  it('is not that of the banks where they only bring the logos', () => {
    const age = TestBed.inject(DataAge);
    age.shown(banksUrl(), 1_000);
    age.shown(ACCOUNTS, 2_000);
    expect(age.oldest()).toBe(2_000);
  });

  it('is that of the banks where the page shows nothing else (S17)', () => {
    const age = TestBed.inject(DataAge);
    age.shown(banksUrl(), 1_000);
    expect(age.oldest()).toBe(1_000);
  });
});
