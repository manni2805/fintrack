import { TestBed } from '@angular/core/testing';
import { COARSE_POINTER, FileDelivery } from './file-delivery';

describe('FileDelivery', () => {
  const file = new File(['%PDF'], 'fintrack-transactions-2026.pdf', { type: 'application/pdf' });
  let canShare: ReturnType<typeof vi.fn> | undefined;
  let share: ReturnType<typeof vi.fn>;
  let clicked: { href: string; download: string; inPage: boolean }[];

  function setUp({ coarse = true, shares = true } = {}) {
    TestBed.configureTestingModule({ providers: [{ provide: COARSE_POINTER, useValue: coarse }] });
    canShare = vi.fn(() => shares);
    share = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, 'canShare', { value: canShare, configurable: true });
    Object.defineProperty(navigator, 'share', { value: share, configurable: true });
    return TestBed.inject(FileDelivery);
  }

  beforeEach(() => {
    clicked = [];
    Object.defineProperty(URL, 'createObjectURL', {
      value: vi.fn(() => 'blob:https://fintrack.test/1'),
      configurable: true,
    });
    Object.defineProperty(URL, 'revokeObjectURL', { value: vi.fn(), configurable: true });
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      clicked.push({
        href: this.getAttribute('href') ?? '',
        download: this.download,
        inPage: document.body.contains(this),
      });
    });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    for (const name of ['canShare', 'share'] as const) {
      Reflect.deleteProperty(navigator, name);
    }
  });

  it('shares on a phone or tablet whose browser can share the file', async () => {
    const delivery = setUp();
    expect(delivery.shares('application/pdf')).toBe(true);
    await expect(delivery.deliver(file)).resolves.toBe('shared');
    expect(canShare).toHaveBeenCalledWith({ files: [file] });
    expect(share).toHaveBeenCalledWith({ files: [file] });
    expect(clicked).toEqual([]);
  });

  it('does nothing else when the user cancels the share sheet', async () => {
    const delivery = setUp();
    share.mockRejectedValue(new DOMException('cancelled', 'AbortError'));
    await expect(delivery.deliver(file)).resolves.toBe('cancelled');
    expect(clicked).toEqual([]);
  });

  it('downloads it when the browser refuses to share it (the tap was too long ago)', async () => {
    const delivery = setUp();
    share.mockRejectedValue(new DOMException('no activation', 'NotAllowedError'));
    await expect(delivery.deliver(file)).resolves.toBe('saved');
    expect(clicked).toHaveLength(1);
  });

  it.each([
    ['a mouse', { coarse: false, shares: true }],
    ['a browser that cannot share files', { coarse: true, shares: false }],
  ])('downloads it with %s, under the name of the API, and lets the URL go', async (_, options) => {
    const delivery = setUp(options);
    vi.useFakeTimers();
    expect(delivery.shares('application/pdf')).toBe(false);
    await expect(delivery.deliver(file)).resolves.toBe('saved');
    expect(share).not.toHaveBeenCalled();
    expect(URL.createObjectURL).toHaveBeenCalledWith(file);
    expect(clicked).toEqual([
      {
        href: 'blob:https://fintrack.test/1',
        download: 'fintrack-transactions-2026.pdf',
        inPage: true,
      },
    ]);
    expect(document.querySelector('a[download]')).toBeNull();
    expect(URL.revokeObjectURL).not.toHaveBeenCalled();
    vi.runAllTimers();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:https://fintrack.test/1');
  });

  it('downloads it where the browser has no Web Share at all', async () => {
    const delivery = setUp();
    Reflect.deleteProperty(navigator, 'canShare');
    expect(delivery.shares('application/pdf')).toBe(false);
    await expect(delivery.deliver(file)).resolves.toBe('saved');
    expect(clicked).toHaveLength(1);
  });
});
