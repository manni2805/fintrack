import { TestBed } from '@angular/core/testing';
import { PnToast } from '@manni2805/pane';
import { provideTestApp } from '../../../testing/test-app';
import { LanguageService } from '../../i18n/language.service';
import { ToastAnnouncer } from './toast-announcer';

describe('ToastAnnouncer', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({ providers: provideTestApp() });
    TestBed.inject(LanguageService).use('en');
    vi.useFakeTimers();
  });
  afterEach(() => vi.useRealTimers());

  function render() {
    const fixture = TestBed.createComponent(ToastAnnouncer);
    TestBed.tick();
    const region = fixture.nativeElement as HTMLElement;
    const after = (ms: number) => {
      vi.advanceTimersByTime(ms);
      TestBed.tick();
      return region.textContent;
    };
    return { region, after, toast: TestBed.inject(PnToast) };
  }

  it('is empty before any toast', () => {
    expect(render().region.textContent).toBe('');
  });

  it('gets the text of a toast, and is empty again after it', () => {
    const { after, toast } = render();
    toast.show('Account added', { tone: 'success' });
    after(60);
    expect(after(100)).toBe('Account added');
    expect(after(4_000)).toBe('');
  });

  it('starts empty also when a toast was shown before it was loaded', () => {
    const toast = TestBed.inject(PnToast);
    toast.show('Saved early');
    vi.advanceTimersByTime(60);
    const { region, after } = render();
    expect(region.textContent).toBe('');
    expect(after(100)).toBe('Saved early');
  });

  it('is emptied before the same text comes again, so it is a change', () => {
    const { after, toast } = render();
    toast.show('Link copied');
    after(60);
    expect(after(100)).toBe('Link copied');
    toast.show('Link copied');
    expect(after(60)).toBe('');
    expect(after(100)).toBe('Link copied');
  });

  it.each(['Deposit deleted', 'Deposit deleted.'])('says where the action of “%s” is', (text) => {
    const { after, toast } = render();
    toast.show(text, { action: { label: 'Undo' } });
    after(60);
    expect(after(100)).toBe('Deposit deleted. “Undo” is at the end of the page.');
  });

  it('leaves errors to Pane: an alert is announced when it appears', () => {
    const { after, toast } = render();
    toast.show('Not saved', { tone: 'danger' });
    after(60);
    expect(after(100)).toBe('');
  });
});
