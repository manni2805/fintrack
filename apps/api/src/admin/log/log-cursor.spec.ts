import { describe, expect, it } from 'vitest';
import { decodeLogCursor, encodeLogCursor } from './log-cursor.js';

const ID = '0190a1b2-c3d4-7e5f-8a6b-1c2d3e4f5a6b';
const AT = '2026-12-22T09:00:00.123456Z';
const encoded = (text: string) => Buffer.from(text).toString('base64url');

describe('the cursor of the log', () => {
  it('holds the time and the id of an entry, and nothing else', () => {
    const cursor = encodeLogCursor({ at: AT, id: ID });
    expect(cursor).toMatch(/^[\w-]+$/);
    expect(Buffer.from(cursor, 'base64url').toString()).toBe(`${AT}_${ID}`);
    expect(decodeLogCursor(cursor)).toEqual({ at: AT, id: ID });
  });

  it.each([
    ['nothing', ''],
    ['an id', ID],
    ['a text', encoded('page 2')],
    ['only a time', encoded(AT)],
    ['a time in milliseconds', encoded(`2026-12-22T09:00:00.123Z_${ID}`)],
    ['a day that does not exist', encoded(`2026-02-30T09:00:00.123456Z_${ID}`)],
    ['a month that does not exist', encoded(`2026-13-01T09:00:00.123456Z_${ID}`)],
    ['24:00', encoded(`2026-12-22T24:00:00.000000Z_${ID}`)],
    ['the year 0', encoded(`0000-12-22T09:00:00.123456Z_${ID}`)],
    ['no id', encoded(`${AT}_1`)],
    ['more after the id', encoded(`${AT}_${ID}_1`)],
    ['a line break at the end', encoded(`${AT}_${ID}\n`)],
    ['padding', `${encodeLogCursor({ at: AT, id: ID })}=`],
    ['a character that is no base64url', `${encodeLogCursor({ at: AT, id: ID })}!`],
  ])('is not %s', (_, cursor) => {
    expect(decodeLogCursor(cursor)).toBeNull();
  });
});
