// Finds mistakes, not style. Run in the main folder: npx eslint@10.17.0 .
// No plugins, so the project needs no extra package.

const RULES = Object.fromEntries([
  'constructor-super', 'for-direction', 'getter-return', 'no-async-promise-executor', 'no-class-assign', 'no-compare-neg-zero',
  'no-cond-assign', 'no-const-assign', 'no-constant-binary-expression', 'no-constant-condition', 'no-debugger', 'no-dupe-args',
  'no-dupe-class-members', 'no-dupe-else-if', 'no-dupe-keys', 'no-duplicate-case', 'no-eval', 'no-ex-assign', 'no-fallthrough',
  'no-func-assign', 'no-implied-eval', 'no-import-assign', 'no-invalid-regexp', 'no-irregular-whitespace', 'no-loss-of-precision',
  'no-new-func', 'no-new-native-nonconstructor', 'no-obj-calls', 'no-redeclare', 'no-self-assign', 'no-self-compare', 'no-setter-return',
  'no-shadow-restricted-names', 'no-sparse-arrays', 'no-this-before-super', 'no-undef', 'no-unexpected-multiline', 'no-unreachable',
  'no-unsafe-finally', 'no-unsafe-negation', 'no-unsafe-optional-chaining', 'no-unused-labels', 'no-useless-backreference', 'no-var',
  'require-yield', 'use-isnan', 'valid-typeof', 'eqeqeq',
].map((rule) => [rule, 'error']));

const names = (list) => Object.fromEntries(list.split(' ').map((name) => [name, 'readonly']));
const BOTH = names('console fetch setTimeout clearTimeout setInterval clearInterval Response URL URLSearchParams AbortController AbortSignal crypto structuredClone performance queueMicrotask TextDecoder TextEncoder Blob EventTarget');
const NODE = names('process Buffer setImmediate');
const BROWSER = names('window document navigator localStorage sessionStorage location WebSocket FormData HTMLElement AudioContext requestAnimationFrame cancelAnimationFrame IntersectionObserver ResizeObserver matchMedia getComputedStyle Image Event history DOMMatrix VTTCue CompressionStream Worker onmessage postMessage');

export default [
  { ignores: ['**/node_modules/', '**/dist/', '**/data/', '**/test-results/', '**/playwright-report/', '**/.unfinished/', '**/.venv/'] },
  {
    files: ['**/*.js', '**/*.jsx', '**/*.mjs'],
    languageOptions: { ecmaVersion: 'latest', sourceType: 'module', parserOptions: { ecmaFeatures: { jsx: true } }, globals: { ...BOTH, ...NODE } },
    linterOptions: { reportUnusedDisableDirectives: 'off' },
    rules: { ...RULES, eqeqeq: ['error', 'always', { null: 'ignore' }], 'no-unused-vars': ['error', { args: 'after-used', argsIgnorePattern: '^next$', ignoreRestSiblings: true, caughtErrors: 'none' }] },
  },
  { files: ['frontend/src/**', 'frontend/public/**', 'e2e/**', 'frontend/test/**'], languageOptions: { globals: BROWSER } },
  { files: ['frontend/public/**'], rules: { 'no-var': 'off' } }, // loaded as it is, also by old browsers
];
