import tsParser from '@typescript-eslint/parser';

export default [
  { ignores: ['dist/**', 'coverage*/**', 'storybook-static/**', 'test-results/**', 'playwright-report/**', 'node_modules/**'] },
  {
    files: ['**/*.{js,mjs,cjs,ts,tsx}'],
    languageOptions: { parser: tsParser, ecmaVersion: 'latest', sourceType: 'module' },
    // Conservative initial rules: do not introduce a formatting migration.
    // TypeScript strict mode and noUnusedLocals/noUnusedParameters remain mandatory.
    rules: {
      'no-debugger': 'error',
      'no-unreachable': 'error',
      'no-var': 'error',
    },
  },
];
