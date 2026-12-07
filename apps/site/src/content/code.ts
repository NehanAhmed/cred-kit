export type CodeTabId = 'mount' | 'database' | 'email' | 'oauth' | 'rate-limits' | 'guard';

export type CodeTab = {
  readonly id: CodeTabId;
  readonly label: string;
  readonly filename: string;
  readonly lang: 'ts';
  readonly description: string;
  readonly code: string;
};

export const codeIntro = 'One config object. One router.';

export const codeTabs: readonly CodeTab[] = [
  {
    id: 'mount',
    label: 'MOUNT',
    filename: 'index.ts',
    lang: 'ts',
    description: 'One config object, one router. Mount it at the same path as `basePath`.',
    code: `import express from 'express';
import { credExpress } from '@cred-kit/express';

const app = express();
app.set('trust proxy', 1);

const cred = await credExpress({
  database: { uri: process.env.MONGO_URI! },
  email: {
    EMAIL_FROM: 'no-reply@example.com',
    BACKEND_URL: 'https://api.example.com',
    SMTP_HOST: process.env.SMTP_HOST!
  },
  jwtSecret: process.env.JWT_SECRET!, // 32+ characters
  clientUrl: 'https://app.example.com',
  backendUrl: 'https://api.example.com'
});

app.use('/api', cred);
app.listen(3000);`
  },
  {
    id: 'database',
    label: 'DATABASE',
    filename: 'database.ts',
    lang: 'ts',
    description:
      'Let cred-kit connect, reuse your Mongoose connection, or plug in your own adapters.',
    code: `// 1. Let cred-kit connect
database: { uri: process.env.MONGO_URI! }

// 2. Reuse your Mongoose connection
database: { connection: mongoose.connection }

// 3. Bring your own adapters
database: { user, refreshToken, audit }`
  },
  {
    id: 'email',
    label: 'EMAIL',
    filename: 'email.ts',
    lang: 'ts',
    description: 'SMTP through Nodemailer, or Resend over HTTPS. Switch by changing config.',
    code: `// SMTP
email: {
  EMAIL_FROM: 'no-reply@example.com',
  BACKEND_URL: 'https://api.example.com',
  SMTP_HOST: 'smtp.example.com',
  SMTP_PORT: 587,
  SMTP_USER: process.env.SMTP_USER,
  SMTP_PASS: process.env.SMTP_PASS
}

// Resend
email: {
  EMAIL_FROM: 'no-reply@example.com',
  BACKEND_URL: 'https://api.example.com',
  RESEND_API_KEY: process.env.RESEND_API_KEY!
}`
  },
  {
    id: 'oauth',
    label: 'OAUTH',
    filename: 'oauth.ts',
    lang: 'ts',
    description: 'Set a client ID and secret. Callback URLs derive from your backend URL.',
    code: `oauth: {
  google: {
    clientId: process.env.GOOGLE_OAUTH_CLIENT_ID!,
    clientSecret: process.env.GOOGLE_OAUTH_CLIENT_SECRET!
  },
  github: {
    clientId: process.env.GITHUB_OAUTH_CLIENT_ID!,
    clientSecret: process.env.GITHUB_OAUTH_CLIENT_SECRET!
  }
}`
  },
  {
    id: 'rate-limits',
    label: 'RATE LIMITS',
    filename: 'rate-limits.ts',
    lang: 'ts',
    description:
      'Override any of the 12 limiters, or share counters across instances with a store.',
    code: `rateLimits: {
  login: { max: 10, windowMs: 10 * 60 * 1000 },
  register: { message: 'Registration is temporarily limited.' }
},
// Share counters across instances (any express-rate-limit Store)
rateLimitStoreFactory: (keyPrefix) => createStore(keyPrefix)`
  },
  {
    id: 'guard',
    label: 'GUARD',
    filename: 'guard.ts',
    lang: 'ts',
    description: 'Protect your own routes with the same access-token check the router uses.',
    code: `import { createAuthGuard } from '@cred-kit/express';

app.get('/dashboard', createAuthGuard({ jwtSecret: process.env.JWT_SECRET! }), (req, res) => {
  res.json({ id: req.user!.id });
});`
  }
];
