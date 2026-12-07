// Conventional Commits with a required body (CLAUDE.md rule 2).
export default {
  extends: ['@commitlint/config-conventional'],
  // Dependabot writes its own bodies (long lines with links); its PRs are reviewed by the owner.
  ignores: [(message) => message.includes('Signed-off-by: dependabot[bot]')],
  rules: {
    'body-empty': [2, 'never'],
    'body-min-length': [2, 'always', 20],
    'header-max-length': [2, 'always', 100],
    'subject-case': [2, 'never', ['sentence-case', 'start-case', 'pascal-case', 'upper-case']],
  },
};
