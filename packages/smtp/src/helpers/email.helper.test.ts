import { afterEach, describe, expect, it, vi } from 'vitest';
import { createEmailAdapter, type EmailSender, type OutboundEmail } from './email.helper.js';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

const BACKEND_URL = 'https://api.example.com';
const EMAIL_FROM = 'no-reply@example.com';
const resetUrl = (token = 'reset-token'): string =>
  `https://app.example.com/reset-password#token=${encodeURIComponent(token)}`;

const createCapturingSender = () => {
  const sent: OutboundEmail[] = [];
  const send: EmailSender = async (message) => {
    sent.push(message);
  };

  return { send, sent };
};

const buildAdapter = (overrides: Partial<Parameters<typeof createEmailAdapter>[1]> = {}) => {
  const fake = createCapturingSender();
  const adapter = createEmailAdapter(fake.send, { EMAIL_FROM, BACKEND_URL, ...overrides });

  return { ...fake, adapter };
};

describe('createEmailAdapter', () => {
  it('sends a verification email whose link points at the API', async () => {
    const { adapter, sent } = buildAdapter();

    await adapter.sendEmailVerification('user@example.com', 'raw-token');

    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      from: EMAIL_FROM,
      to: 'user@example.com',
      subject: 'Email Verification'
    });
    expect(sent[0].html).toContain(`${BACKEND_URL}/api/auth/verify-email/raw-token`);
  });

  it('does not resolve before the transport accepts the message', async () => {
    let release: (() => void) | undefined;
    const send: EmailSender = () =>
      new Promise((resolve) => {
        release = resolve;
      });
    const adapter = createEmailAdapter(send, { EMAIL_FROM, BACKEND_URL });

    let settled = false;
    const pending = adapter.sendEmailVerification('user@example.com', 'raw-token').then(() => {
      settled = true;
    });

    await Promise.resolve();
    expect(settled).toBe(false);

    release?.();
    await pending;
    expect(settled).toBe(true);
  });

  it('propagates delivery failures with the transport error as cause', async () => {
    const transportError = new Error('connection refused');
    const failing: EmailSender = async () => {
      throw transportError;
    };
    const adapter = createEmailAdapter(failing, { EMAIL_FROM, BACKEND_URL });

    const error = await adapter
      .sendEmailVerification('user@example.com', 'raw-token')
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toContain('failed to send "Email Verification"');
    expect((error as Error).cause).toBe(transportError);
  });

  it('renders the client reset URL and states the expiry in UTC by default', async () => {
    const { adapter, sent } = buildAdapter();
    const url = resetUrl();

    await adapter.sendPasswordReset('user@example.com', url);

    expect(sent[0]).toMatchObject({
      to: 'user@example.com',
      subject: 'Password Reset Link'
    });
    expect(sent[0].html).toContain(url);
    expect(sent[0].html).toMatch(/expire at [A-Z][a-z]{2} \d{1,2}, \d{4}, .* UTC/);
  });

  it.each([
    ['a relative URL', '/reset-password#token=reset-token'],
    ['a non-http scheme', 'ftp://app.example.com/reset-password#token=reset-token'],
    ['a missing token fragment', 'https://app.example.com/reset-password'],
    [
      'a token in the query instead of the fragment',
      'https://app.example.com/reset-password?token=reset-token'
    ],
    ['a token in the path', 'https://app.example.com/reset-password/reset-token'],
    ['an empty token fragment', 'https://app.example.com/reset-password#token=']
  ])('rejects an unsafe reset URL: %s', async (_label, url) => {
    const { adapter, sent } = buildAdapter();

    await expect(adapter.sendPasswordReset('user@example.com', url)).rejects.toThrow(/reset URL/);
    expect(sent).toHaveLength(0);
  });

  it('tolerates a trailing slash on BACKEND_URL', async () => {
    const { adapter, sent } = buildAdapter({ BACKEND_URL: 'https://api.example.com/' });

    await adapter.sendEmailVerification('user@example.com', 'raw-token');

    expect(sent[0].html).toContain('https://api.example.com/api/auth/verify-email/raw-token');
    expect(sent[0].html).not.toContain('api.example.com//api');
  });

  it('URL-encodes tokens before embedding them in the link', async () => {
    const { adapter, sent } = buildAdapter();

    await adapter.sendEmailVerification('user@example.com', 'a/b+c d');

    expect(sent[0].html).toContain('/api/auth/verify-email/a%2Fb%2Bc%20d');
  });

  it('uses a custom auth path prefix for verification links but not reset URLs', async () => {
    const { adapter, sent } = buildAdapter({ authPathPrefix: '/auth' });

    await adapter.sendEmailVerification('user@example.com', 'raw-token');
    await adapter.sendPasswordReset('user@example.com', resetUrl());

    expect(sent[0].html).toContain(`${BACKEND_URL}/auth/verify-email/raw-token`);
    expect(sent[0].html).not.toContain('/api/auth/');
    expect(sent[1].html).toContain(resetUrl());
    expect(sent[1].html).not.toContain('/auth/reset-password');
  });

  it('sends an OAuth account-linked notification', async () => {
    const { adapter, sent } = buildAdapter();

    await adapter.sendOAuthAccountLinked?.('user@example.com', 'google');

    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      from: EMAIL_FROM,
      to: 'user@example.com',
      subject: 'OAuth Account Linked'
    });
    expect(sent[0].html).toContain('google');
  });

  it.each([
    ['empty', ''],
    ['whitespace only', '   '],
    ['missing leading slash', 'api/auth'],
    ['trailing slash', '/api/auth/'],
    ['root slash', '/'],
    ['query string', '/api/auth?tenant=cred'],
    ['fragment', '/api/auth#fragment'],
    ['inner whitespace', '/api auth'],
    ['double quote', '/api/"auth'],
    ['single quote', "/api/'auth"]
  ])('rejects an invalid auth path prefix: %s', (_label, prefix) => {
    const { send } = createCapturingSender();

    expect(() =>
      createEmailAdapter(send, { EMAIL_FROM, BACKEND_URL, authPathPrefix: prefix })
    ).toThrow(/authPathPrefix/);
  });

  it('honours a custom time zone for the reset expiry', async () => {
    const { adapter, sent } = buildAdapter({ timeZone: 'Asia/Kolkata' });

    await adapter.sendPasswordReset('user@example.com', resetUrl());

    expect(sent[0].html).toMatch(/GMT\+5:30/);
  });

  it.each([
    ['relative URL', 'api.example.com'],
    ['non http scheme', 'ftp://api.example.com'],
    ['query string', 'https://api.example.com/?tenant=cred']
  ])('rejects an invalid BACKEND_URL: %s', (_label, backendUrl) => {
    const { send } = createCapturingSender();

    expect(() => createEmailAdapter(send, { EMAIL_FROM, BACKEND_URL: backendUrl })).toThrow(
      /BACKEND_URL/
    );
  });

  it('rejects a missing sender address', () => {
    const { send } = createCapturingSender();

    expect(() => createEmailAdapter(send, { EMAIL_FROM: '  ', BACKEND_URL })).toThrow(/EMAIL_FROM/);
  });

  it('accepts a single address with a display name', async () => {
    const { adapter, sent } = buildAdapter({
      EMAIL_FROM: 'Cred Kit <no-reply@example.com>'
    });

    await adapter.sendEmailVerification('user@example.com', 'raw-token');

    expect(sent[0].from).toBe('Cred Kit <no-reply@example.com>');
  });

  it.each([
    ['CRLF header injection', 'no-reply@example.com\r\nBcc: evil@example.com', /control/],
    ['control characters', 'no-reply@example.com\u0000', /control/],
    ['multiple addresses', 'a@example.com, b@example.com', /exactly one/],
    ['multiple angle addresses', 'A <a@example.com>, B <b@example.com>', /exactly one/],
    ['invalid address', 'not-an-email', /valid single email/],
    ['unmatched bracket', 'Cred <no-reply@example.com', /exactly one/],
    ['nested brackets', 'Cred <<no-reply@example.com>>', /exactly one/],
    ['trailing text after bracket', 'Cred <no-reply@example.com> extra', /exactly one/]
  ])('rejects an invalid EMAIL_FROM: %s', (_label, from, expected) => {
    const { send } = createCapturingSender();

    expect(() => createEmailAdapter(send, { EMAIL_FROM: from, BACKEND_URL })).toThrow(expected);
  });

  it('forwards idempotency keys for verification and reset emails', async () => {
    const { adapter, sent } = buildAdapter();

    await adapter.sendEmailVerification('user@example.com', 'raw-token', {
      idempotencyKey: 'req-1:verify'
    });
    await adapter.sendPasswordReset('user@example.com', resetUrl(), {
      idempotencyKey: 'req-2:reset'
    });

    expect(sent[0].idempotencyKey).toBe('req-1:verify');
    expect(sent[1].idempotencyKey).toBe('req-2:reset');
  });

  it('sends security notification emails and forwards their idempotency keys', async () => {
    const { adapter, sent } = buildAdapter();

    await adapter.sendPasswordChanged?.('user@example.com', { idempotencyKey: 'req-pw' });
    await adapter.sendPasswordResetCompleted?.('user@example.com');
    await adapter.sendAccountDeleted?.('user@example.com', { idempotencyKey: 'req-del' });
    await adapter.sendNewLogin?.(
      'user@example.com',
      { ip: '1.2.3.4', userAgent: 'Test Agent' },
      { idempotencyKey: 'req-login' }
    );

    expect(sent.map((message) => message.subject)).toEqual([
      'Password Changed',
      'Password Reset Completed',
      'Account Deleted',
      'New Login'
    ]);
    expect(sent.map((message) => message.to)).toEqual([
      'user@example.com',
      'user@example.com',
      'user@example.com',
      'user@example.com'
    ]);
    expect(sent.map((message) => message.idempotencyKey)).toEqual([
      'req-pw',
      undefined,
      'req-del',
      'req-login'
    ]);
    expect(sent[3].html).toContain('1.2.3.4');
    expect(sent[3].html).toContain('Test Agent');
  });

  it('sends account-exists, account-locked, and session-revoked notifications', async () => {
    const { adapter, sent } = buildAdapter();
    const lockoutUntil = new Date('2026-01-01T00:15:00.000Z');

    await adapter.sendAccountExists?.('user@example.com', { idempotencyKey: 'req-exists' });
    await adapter.sendAccountLocked?.(
      'user@example.com',
      { lockoutUntil },
      { idempotencyKey: 'req-locked' }
    );
    await adapter.sendSessionRevoked?.('user@example.com', { idempotencyKey: 'req-revoked' });

    expect(sent.map((message) => message.subject)).toEqual([
      'Account Already Exists',
      'Account Locked',
      'Sessions Revoked'
    ]);
    expect(sent.map((message) => message.idempotencyKey)).toEqual([
      'req-exists',
      'req-locked',
      'req-revoked'
    ]);
    expect(sent[0].html).toContain('already exists');
    expect(sent[1].html).toContain(lockoutUntil.toISOString());
    expect(sent[2].html).toContain('refresh token');
  });

  it('rejects plain HTTP BACKEND_URL in production', () => {
    vi.stubEnv('NODE_ENV', 'production');
    const { send } = createCapturingSender();

    expect(() =>
      createEmailAdapter(send, { EMAIL_FROM, BACKEND_URL: 'http://api.example.com' })
    ).toThrow(/https/);
  });

  it('rejects plain HTTP reset URLs in production, including loopback', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    const { adapter, sent } = buildAdapter();

    await expect(
      adapter.sendPasswordReset(
        'user@example.com',
        'http://localhost:3000/reset-password#token=reset-token'
      )
    ).rejects.toThrow(/https/);
    expect(sent).toHaveLength(0);
  });

  it('allows loopback HTTP links outside production', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    const { adapter, sent } = buildAdapter({ BACKEND_URL: 'http://localhost:4000' });

    await adapter.sendEmailVerification('user@example.com', 'raw-token');
    await adapter.sendPasswordReset(
      'user@example.com',
      'http://localhost:3000/reset-password#token=reset-token'
    );

    expect(sent[0].html).toContain('http://localhost:4000/api/auth/verify-email/raw-token');
    expect(sent[1].html).toContain('http://localhost:3000/reset-password#token=reset-token');
  });

  it('derives the displayed reset expiry from resetTokenTtlMs', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));

    const oneHour = buildAdapter({ timeZone: 'UTC' });
    await oneHour.adapter.sendPasswordReset('user@example.com', resetUrl());
    expect(oneHour.sent[0].html).toMatch(/Jan 1, 2026, 1:00\s*AM UTC/);

    const twoHours = buildAdapter({ timeZone: 'UTC', resetTokenTtlMs: 2 * 60 * 60 * 1000 });
    await twoHours.adapter.sendPasswordReset('user@example.com', resetUrl());
    expect(twoHours.sent[0].html).toMatch(/Jan 1, 2026, 2:00\s*AM UTC/);
  });

  it('rejects an unknown time zone instead of silently using the server zone', () => {
    const { send } = createCapturingSender();

    expect(() =>
      createEmailAdapter(send, { EMAIL_FROM, BACKEND_URL, timeZone: 'Mars/Olympus' })
    ).toThrow(/timeZone/);
  });

  it.each([0, -1, 1.5])('rejects a non positive reset token lifetime: %s', (ttl) => {
    const { send } = createCapturingSender();

    expect(() =>
      createEmailAdapter(send, { EMAIL_FROM, BACKEND_URL, resetTokenTtlMs: ttl })
    ).toThrow(/resetTokenTtlMs/);
  });
});
