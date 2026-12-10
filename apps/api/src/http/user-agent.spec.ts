import { describe, expect, it } from 'vitest';
import { USER_AGENT_MAX_LENGTH, shortUserAgent } from './user-agent.js';

describe('shortUserAgent', () => {
  it('keeps a usual user agent as it is', () => {
    const firefox =
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:150.0) Gecko/20100101 Firefox/150.0';
    expect(shortUserAgent(firefox)).toBe(firefox);
  });

  it(`cuts a long one to ${USER_AGENT_MAX_LENGTH} code points without splitting a character`, () => {
    const long = `${'a'.repeat(USER_AGENT_MAX_LENGTH - 1)}😀😀😀`;
    const short = shortUserAgent(long);
    expect(Array.from(short!)).toHaveLength(USER_AGENT_MAX_LENGTH);
    expect(short!.endsWith('😀')).toBe(true);
  });

  it('removes control characters and collapses white space', () => {
    expect(shortUserAgent('  Agent\u0000/1.0\r\n  (Test)\t ')).toBe('Agent/1.0 (Test)');
  });

  it.each([[undefined], [''], ['   '], [['two', 'values']], ['\u0007\u0008']])(
    'returns null for %j',
    (value) => {
      expect(shortUserAgent(value)).toBeNull();
    },
  );
});
