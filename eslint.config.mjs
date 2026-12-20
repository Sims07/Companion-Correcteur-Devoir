import tsParser from '@typescript-eslint/parser';
import reactHooks from 'eslint-plugin-react-hooks';

export default [
  { ignores: ['dist/**', 'coverage*/**', 'storybook-static/**', 'test-results/**', 'playwright-report/**', 'node_modules/**'] },
  {
    files: ['**/*.{js,mjs,cjs,ts,tsx}'],
    languageOptions: { parser: tsParser, ecmaVersion: 'latest', sourceType: 'module' },
    plugins: { 'react-hooks': reactHooks },
    // Conservative initial rules: do not introduce a formatting migration.
    // TypeScript strict mode and noUnusedLocals/noUnusedParameters remain mandatory.
    rules: {
      'no-debugger': 'error',
      'no-unreachable': 'error',
      'no-var': 'error',
      'no-async-promise-executor': 'error',
      'no-unsafe-finally': 'error',
      'no-constant-binary-expression': 'error',
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'error',
    },
  },
];
