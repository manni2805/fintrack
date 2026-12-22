// ESLint flat config for the FinTrack workspace.
import eslint from '@eslint/js';
import angular from 'angular-eslint';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: [
      '**/dist/',
      '**/coverage/',
      '**/out-tsc/',
      '**/.angular/',
      '.tools/',
      '**/node_modules/',
    ],
  },
  {
    files: ['**/*.ts'],
    extends: [
      eslint.configs.recommended,
      ...tseslint.configs.strict,
      ...tseslint.configs.stylistic,
    ],
    rules: {
      '@typescript-eslint/explicit-member-accessibility': ['error', { accessibility: 'no-public' }],
      // NestJS modules are empty classes that only carry a decorator.
      '@typescript-eslint/no-extraneous-class': ['error', { allowWithDecorator: true }],
    },
  },
  {
    files: ['apps/web/**/*.ts'],
    extends: [...angular.configs.tsRecommended],
    processor: angular.processInlineTemplates,
    rules: {
      '@angular-eslint/component-selector': [
        'error',
        { type: 'element', prefix: 'ft', style: 'kebab-case' },
      ],
      '@angular-eslint/directive-selector': [
        'error',
        { type: 'attribute', prefix: 'ft', style: 'camelCase' },
      ],
      '@angular-eslint/prefer-on-push-component-change-detection': 'error',
      '@angular-eslint/prefer-signals': 'error',
      // Angular injects component styles as <style> elements, which the CSP blocks (ADR 0021).
      'no-restricted-syntax': [
        'error',
        {
          selector:
            "Decorator > CallExpression[callee.name='Component'] > ObjectExpression > Property:matches([key.name=/^(styles|styleUrls?)$/], [key.value=/^(styles|styleUrls?)$/])",
          message:
            'FinTrack components define no component styles (styles, styleUrl, styleUrls): put them in src/styles.css (ADR 0021).',
        },
      ],
    },
  },
  {
    // The barrel re-exports every Pane component: one import of it in the initial bundle pulls in
    // every component a lazy page uses. Specs are not bundled.
    files: ['apps/web/**/*.ts'],
    ignores: ['**/*.spec.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: '@manni2805/pane',
              message:
                'Import Pane from its entry point (@manni2805/pane/button, @manni2805/pane/list-row, …, @manni2805/pane/core), so that lazy pages keep their components out of the initial bundle.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['**/*.spec.ts'],
    rules: {
      '@typescript-eslint/no-non-null-assertion': 'off',
    },
  },
  {
    files: ['e2e/**/*.ts'],
    rules: {
      // Playwright reads what a fixture needs from this pattern, also when it is nothing.
      'no-empty-pattern': ['error', { allowObjectPatternsAsParameters: true }],
    },
  },
  {
    files: ['apps/web/**/*.html'],
    extends: [...angular.configs.templateRecommended, ...angular.configs.templateAccessibility],
    rules: {
      // Pane's `button[pnIconButton]` has no text; its required `label` input becomes the aria-label.
      '@angular-eslint/template/elements-content': ['error', { allowList: ['label'] }],
    },
  },
  {
    files: ['**/*.mjs', '**/*.js'],
    extends: [eslint.configs.recommended],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      globals: {
        process: 'readonly',
        console: 'readonly',
        Buffer: 'readonly',
        URL: 'readonly',
        fetch: 'readonly',
      },
    },
  },
);
