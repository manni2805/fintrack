import { convertToParamMap } from '@angular/router';
import { readPage } from './paged-list';

describe('readPage()', () => {
  it('reads the page in the address, 1 unless it is a whole number from 1 on', () => {
    const page = (value?: string) => readPage(convertToParamMap(value ? { page: value } : {}));
    expect(page('7')).toBe(7);
    for (const broken of [undefined, '0', '-2', '1.5', 'x', '99999999999', '1000001']) {
      expect(page(broken)).toBe(1);
    }
  });
});
