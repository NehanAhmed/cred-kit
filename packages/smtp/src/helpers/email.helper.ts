import {
  accountDeleted,
  accountExists,
  accountLocked,
  emailVerification,
  newLogin,
  oauthAccountLinked,
  passwordChanged,
  passwordReset,
  passwordResetCompleted,
  sessionRevoked,
  type EmailAdapter,
  type EmailSendOptions,
  type NewLoginDetails
} from '@cred-kit/core';

const PREFIX = '@cred-kit/smtp';

/** Reset links stay valid for one hour, matching core's reset-token TTL. */
const DEFAULT_RESET_TOKEN_TTL_MS = 60 * 60 * 1000;

const EMAIL_VERIFICATION_SUBJECT = 'Email Verification';
const PASSWORD_RESET_SUBJECT = 'Password Reset Link';
const OAUTH_ACCOUNT_LINKED_SUBJECT = 'OAuth Account Linked';
const PASSWORD_CHANGED_SUBJECT = 'Password Changed';
const PASSWORD_RESET_COMPLETED_SUBJECT = 'Password Reset Completed';
const ACCOUNT_DELETED_SUBJECT = 'Account Deleted';
const ACCOUNT_EXISTS_SUBJECT = 'Account Already Exists';
const ACCOUNT_LOCKED_SUBJECT = 'Account Locked';
const SESSION_REVOKED_SUBJECT = 'Sessions Revoked';
const NEW_LOGIN_SUBJECT = 'New Login';

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

const assertSafeEmailUrl = (name: string, url: URL): void => {
  if (url.protocol === 'https:') {
    return;
  }

  if (
    url.protocol === 'http:' &&
    process.env.NODE_ENV !== 'production' &&
    LOOPBACK_HOSTS.has(url.hostname.toLowerCase())
  ) {
    return;
  }

  throw new Error(
    `${PREFIX}: "${name}" must use https${
      process.env.NODE_ENV === 'production'
        ? ''
        : ' (http is allowed only for localhost in non-production)'
    }, received "${url.protocol}"`
  );
};

/** Transport-neutral message handed to an email transport. */
export type OutboundEmail = {
  from: string;
  to: string;
  subject: string;
  html: string;
  /** Optional provider idempotency key for retried/correlated sends. */
  idempotencyKey?: string;
};

/** The one operation a transport (SMTP, Resend, ...) must provide. */
export type EmailSender = (message: OutboundEmail) => Promise<void>;

export type emailAdapterOptions = {
  /** Envelope sender used for every message. */
  EMAIL_FROM: string;
  /** Public base URL used to build the verification and reset links. */
  BACKEND_URL: string;
  /**
   * Public path prefix for the auth routes, used to build verification links.
   * Defaults to `/api/auth`. Set this to the prefix your host mounts the router
   * under (for example `/auth` when the router is mounted at `/auth` rather
   * than `/api`). Password-reset links are built by core/client configuration,
   * not from this prefix.
   */
  authPathPrefix?: string;
  /** IANA time zone used for the reset-link expiry. Defaults to `UTC`. */
  timeZone?: string;
  /** Lifetime of the reset link shown in the email. Defaults to one hour. */
  resetTokenTtlMs?: number;
};

/** Default public path prefix for the auth routes. */
export const DEFAULT_AUTH_PATH_PREFIX = '/api/auth';

const ADDRESS_PATTERN =
  /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/;

const assertValidAddress = (value: string): string => {
  if (!ADDRESS_PATTERN.test(value) || value.length > 254) {
    throw new Error(`${PREFIX}: "EMAIL_FROM" must contain a valid single email address`);
  }
  return value;
};

const parseFromAddress = (value: string): string => {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error(`${PREFIX}: "EMAIL_FROM" is required`);
  }

  const trimmed = value.trim();
  if (trimmed.length > 320) {
    throw new Error(`${PREFIX}: "EMAIL_FROM" is too long`);
  }

  // Reject control characters (including CR/LF) before any parsing so header
  // injection cannot reach Nodemailer or Resend.
  if (/[\u0000-\u001f\u007f]/.test(trimmed)) {
    throw new Error(`${PREFIX}: "EMAIL_FROM" must not contain control characters`);
  }

  const openBracket = trimmed.indexOf('<');
  const closeBracket = trimmed.indexOf('>');
  if (openBracket !== -1 || closeBracket !== -1) {
    if (
      openBracket === -1 ||
      closeBracket !== trimmed.length - 1 ||
      closeBracket < openBracket ||
      trimmed.indexOf('<', openBracket + 1) !== -1
    ) {
      throw new Error(`${PREFIX}: "EMAIL_FROM" must contain exactly one address`);
    }

    const displayName = trimmed.slice(0, openBracket).trim();
    const address = trimmed.slice(openBracket + 1, closeBracket).trim();

    if (displayName !== '' && /[;,]/.test(displayName)) {
      throw new Error(`${PREFIX}: "EMAIL_FROM" must contain exactly one address`);
    }
    assertValidAddress(address);
    return trimmed;
  }

  if (/[;,]/.test(trimmed)) {
    throw new Error(`${PREFIX}: "EMAIL_FROM" must contain exactly one address`);
  }

  assertValidAddress(trimmed);
  return trimmed;
};

/**
 * Accepts `https://api.example.com/` and `https://api.example.com` alike and
 * rejects anything that would produce a broken or unsafe link.
 */
const parseBackendUrl = (value: string): string => {
  let url: URL;

  try {
    url = new URL(value);
  } catch {
    throw new Error(`${PREFIX}: "BACKEND_URL" must be an absolute URL, received "${value}"`);
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error(`${PREFIX}: "BACKEND_URL" must use http or https, received "${url.protocol}"`);
  }

  assertSafeEmailUrl('BACKEND_URL', url);

  if (url.search !== '' || url.hash !== '') {
    throw new Error(`${PREFIX}: "BACKEND_URL" must not contain a query string or fragment`);
  }

  return url.href.replace(/\/+$/, '');
};

const assertPositiveInteger = (name: string, value: number): number => {
  if (!Number.isInteger(value) || value <= 0) {
    throw new Error(`${PREFIX}: "${name}" must be a positive integer, received "${value}"`);
  }

  return value;
};

/**
 * Validates the public auth path prefix used in email links. The prefix is
 * joined directly onto `BACKEND_URL`, so a missing leading slash, a trailing
 * slash, or a query/fragment would produce a broken link.
 */
const parseAuthPathPrefix = (value: string | undefined): string => {
  if (value === undefined) return DEFAULT_AUTH_PATH_PREFIX;

  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error(`${PREFIX}: "authPathPrefix" must be a non-empty string`);
  }

  if (!value.startsWith('/')) {
    throw new Error(`${PREFIX}: "authPathPrefix" must start with "/", received "${value}"`);
  }

  if (value === '/' || value.endsWith('/')) {
    throw new Error(`${PREFIX}: "authPathPrefix" must not end with "/", received "${value}"`);
  }

  if (
    value.includes('?') ||
    value.includes('#') ||
    /\s/.test(value) ||
    value.includes('"') ||
    value.includes("'")
  ) {
    throw new Error(`${PREFIX}: "authPathPrefix" must be a plain URL path, received "${value}"`);
  }

  return value;
};

/**
 * Formats expiry in a fixed time zone with an explicit zone suffix. Relying on
 * `toLocaleString` without a zone silently printed the server's local time.
 */
const createExpiryFormatter = (timeZone: string): ((date: Date) => string) => {
  let formatter: Intl.DateTimeFormat;

  try {
    formatter = new Intl.DateTimeFormat('en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      timeZoneName: 'short',
      timeZone
    });
  } catch (error) {
    throw new Error(`${PREFIX}: invalid "timeZone" "${timeZone}"`, { cause: error });
  }

  return (date) => formatter.format(date);
};

const parseResetUrl = (value: string): string => {
  let url: URL;

  try {
    url = new URL(value);
  } catch {
    throw new Error(`${PREFIX}: reset URL must be an absolute URL`);
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error(`${PREFIX}: reset URL must use http or https`);
  }

  assertSafeEmailUrl('reset URL', url);

  const token = new URLSearchParams(url.hash.slice(1)).get('token');
  if (!token) {
    throw new Error(`${PREFIX}: reset URL must carry the token in a #token= fragment`);
  }

  return url.toString();
};

/**
 * Maps core's `EmailAdapter` contract onto a transport supplied by the caller.
 *
 * Both built-in transports (SMTP and Resend) go through this function so email
 * copy, link building and expiry formatting can never drift apart.
 *
 * Every send is awaited and failures are propagated: core keeps a pending
 * registration when `sendEmailVerification` rejects and leaves the reset token
 * rolled back when `sendPasswordReset` rejects. Failures are re-thrown with the
 * transport error preserved as `cause`; the raw token never appears in the
 * message.
 */
export const createEmailAdapter = (
  send: EmailSender,
  options: emailAdapterOptions
): EmailAdapter => {
  const from = parseFromAddress(options.EMAIL_FROM);
  const backendUrl = parseBackendUrl(options.BACKEND_URL);
  const authPathPrefix = parseAuthPathPrefix(options.authPathPrefix);
  const formatExpiry = createExpiryFormatter(options.timeZone?.trim() || 'UTC');
  const resetTokenTtlMs = assertPositiveInteger(
    'resetTokenTtlMs',
    options.resetTokenTtlMs ?? DEFAULT_RESET_TOKEN_TTL_MS
  );

  const sendMessage = async (
    to: string,
    subject: string,
    html: string,
    options?: EmailSendOptions
  ): Promise<void> => {
    try {
      await send({
        from,
        to,
        subject,
        html,
        ...(options?.idempotencyKey ? { idempotencyKey: options.idempotencyKey } : {})
      });
    } catch (error) {
      // Never include the recipient address in transport error messages.
      throw new Error(`${PREFIX}: failed to send "${subject}"`, { cause: error });
    }
  };

  return {
    sendEmailVerification: async (
      email: string,
      rawToken: string,
      options?: EmailSendOptions
    ): Promise<void> => {
      const verificationLink = `${backendUrl}${authPathPrefix}/verify-email/${encodeURIComponent(rawToken)}`;

      await sendMessage(
        email,
        EMAIL_VERIFICATION_SUBJECT,
        emailVerification(verificationLink),
        options
      );
    },
    sendPasswordReset: async (
      email: string,
      resetUrl: string,
      options?: EmailSendOptions
    ): Promise<void> => {
      const resetLink = parseResetUrl(resetUrl);
      const expiresAt = formatExpiry(new Date(Date.now() + resetTokenTtlMs));

      await sendMessage(
        email,
        PASSWORD_RESET_SUBJECT,
        passwordReset(resetLink, expiresAt),
        options
      );
    },
    sendOAuthAccountLinked: async (email: string, provider: 'google' | 'github'): Promise<void> => {
      await sendMessage(email, OAUTH_ACCOUNT_LINKED_SUBJECT, oauthAccountLinked(provider));
    },
    sendPasswordChanged: async (email: string, options?: EmailSendOptions): Promise<void> => {
      await sendMessage(email, PASSWORD_CHANGED_SUBJECT, passwordChanged(), options);
    },
    sendPasswordResetCompleted: async (
      email: string,
      options?: EmailSendOptions
    ): Promise<void> => {
      await sendMessage(email, PASSWORD_RESET_COMPLETED_SUBJECT, passwordResetCompleted(), options);
    },
    sendAccountDeleted: async (email: string, options?: EmailSendOptions): Promise<void> => {
      await sendMessage(email, ACCOUNT_DELETED_SUBJECT, accountDeleted(), options);
    },
    sendAccountExists: async (email: string, options?: EmailSendOptions): Promise<void> => {
      await sendMessage(email, ACCOUNT_EXISTS_SUBJECT, accountExists(), options);
    },
    sendAccountLocked: async (
      email: string,
      details: { lockoutUntil: Date },
      options?: EmailSendOptions
    ): Promise<void> => {
      await sendMessage(email, ACCOUNT_LOCKED_SUBJECT, accountLocked(details), options);
    },
    sendSessionRevoked: async (email: string, options?: EmailSendOptions): Promise<void> => {
      await sendMessage(email, SESSION_REVOKED_SUBJECT, sessionRevoked(), options);
    },
    sendNewLogin: async (
      email: string,
      details: NewLoginDetails,
      options?: EmailSendOptions
    ): Promise<void> => {
      await sendMessage(email, NEW_LOGIN_SUBJECT, newLogin(details), options);
    }
  };
};
