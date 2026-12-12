import { version } from '../../../../../package.json';

/**
 * The source code link of Settings → About (AGPL-3.0-or-later section 13, ADR 0009). It is part of the build
 * configuration: whoever runs a modified FinTrack points `SOURCE_REPOSITORY` at their own source.
 */
export const SOURCE_REPOSITORY = 'https://github.com/manni2805/fintrack';

/** The version of this build: the root `package.json`, which every release sets. */
export const APP_VERSION: string = version;

/**
 * The source of the running version: the release tag, or the repository itself before the first
 * release (0.0.0 has no tag).
 */
export const SOURCE_CODE_URL =
  APP_VERSION === '0.0.0' ? SOURCE_REPOSITORY : `${SOURCE_REPOSITORY}/tree/v${APP_VERSION}`;
