/**
 * Longest user agent kept with a session, in code points. Common browser user agents are 100–160
 * characters; 200 keeps them whole for the session list (S15) while a forged header cannot fill
 * the table.
 */
export const USER_AGENT_MAX_LENGTH = 200;

/**
 * The `User-Agent` header as it is stored with a signed-in session (`user_session.user_agent`) and
 * shown in the user's own session list: control and format characters removed, white space
 * collapsed, at most `USER_AGENT_MAX_LENGTH` code points. `null` if nothing usable remains. Never
 * logged.
 */
export function shortUserAgent(header: unknown): string | null {
  if (typeof header !== 'string') return null;
  const cleaned = header
    .replace(/[\t\n\v\f\r]/g, ' ')
    .replace(/[\p{Cc}\p{Cf}]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (cleaned === '') return null;
  return Array.from(cleaned).slice(0, USER_AGENT_MAX_LENGTH).join('').trimEnd();
}
