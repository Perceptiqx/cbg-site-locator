/**
 * Flat ESLint — catch undefined / unused refs in webapp/src + webapp/api.
 * S1.1 Item 0: no-undef would have blocked the isPhoneViewport rename crash.
 */
import globals from 'globals';

export default [
  {
    ignores: [
      'dist/**',
      'node_modules/**',
      'public/**',
      'e2e/**',
      'test/**',
      'scripts/**',
      'playwright.config.*',
      'vite.config.*',
      'eslint.config.js',
    ],
  },
  {
    files: ['src/**/*.{js,mjs,cjs}', 'api/**/*.{js,mjs,cjs}'],
    languageOptions: {
      // 2025+ parses import attributes (`with { type: 'json' }`).
      ecmaVersion: 2025,
      sourceType: 'module',
      globals: {
        ...globals.browser,
        ...globals.node,
        // Vite define — injected at build time (see vite.config).
        __APP_VERSION__: 'readonly',
        __GIT_SHA__: 'readonly',
        __MODEL_LABEL__: 'readonly',
      },
    },
    linterOptions: {
      reportUnusedDisableDirectives: 'error',
    },
    rules: {
      'no-undef': 'error',
      'no-unused-vars': ['error', {
        argsIgnorePattern: '^_',
        varsIgnorePattern: '^_',
        caughtErrorsIgnorePattern: '^_',
        ignoreRestSiblings: true,
      }],
    },
  },
];
