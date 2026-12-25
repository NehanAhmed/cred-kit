import tseslint from 'typescript-eslint';

/**
 * @cred-kit/adapter-conformance only exercises @cred-kit/core's storage
 * contracts. It must remain runnable in any test environment, so framework,
 * database, and mail libraries are out of scope.
 */
const outOfScopeLibraries = [
  'express',
  'mongoose',
  'passport',
  'passport-google-oauth20',
  'passport-github2',
  'nodemailer',
  'express-rate-limit',
  'helmet',
  'cors',
  'cookie-parser',
  'jsonwebtoken',
  'bcryptjs'
];

export default tseslint.config(
  { ignores: ['dist/', 'node_modules/'] },
  tseslint.configs.recommended,
  {
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'error',
        {
          argsIgnorePattern: '^_',
          varsIgnorePattern: '^_',
          caughtErrorsIgnorePattern: '^_'
        }
      ],
      'no-restricted-imports': [
        'error',
        {
          patterns: outOfScopeLibraries.map((lib) => ({
            group: [lib, `${lib}/*`],
            message: `@cred-kit/adapter-conformance tests storage contracts; "${lib}" must not be imported.`
          }))
        }
      ]
    }
  }
);
