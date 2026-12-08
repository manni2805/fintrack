// Conventional Commits with a required body (CLAUDE.md rule 2).
import { isDependabotCommit } from './tools/commitlint-ignore.mjs';

export default {
  extends: ['@commitlint/config-conventional'],
  // Dependabot writes its own bodies (long lines with links); its PRs are reviewed by the owner.
  ignores: [isDependabotCommit],
  rules: {
    'body-empty': [2, 'never'],
    'body-min-length': [2, 'always', 20],
    'header-max-length': [2, 'always', 100],
    'subject-case': [2, 'never', ['sentence-case', 'start-case', 'pascal-case', 'upper-case']],
  },
};
