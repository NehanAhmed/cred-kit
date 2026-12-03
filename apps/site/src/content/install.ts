export const installCommands = {
  pnpm: 'pnpm add @cred-kit/express express cookie-parser express-rate-limit mongoose nodemailer',
  npm: 'npm install @cred-kit/express express cookie-parser express-rate-limit mongoose nodemailer',
  yarn: 'yarn add @cred-kit/express express cookie-parser express-rate-limit mongoose nodemailer'
} as const;

export type PackageManager = keyof typeof installCommands;

export const packageManagers = ['pnpm', 'npm', 'yarn'] as const;

export const installFooter = 'Node.js 22+ · ESM only · MongoDB';
