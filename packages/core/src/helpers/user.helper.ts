import type { PublicUser, User } from '../types/auth.types.js';

export const USERNAME_MIN_LENGTH = 3;
export const USERNAME_MAX_LENGTH = 30;
const USERNAME_PATTERN = /^[a-z0-9_.-]{3,30}$/;

/**
 * Names reserved for operators/official channels. Compared after
 * canonicalization so `Admin`, ` admin `, and `admin` are all rejected.
 */
export const RESERVED_USERNAMES = new Set([
  'admin',
  'administrator',
  'root',
  'system',
  'support',
  'help',
  'helpdesk',
  'security',
  'moderator',
  'staff',
  'official',
  'credkit',
  'cred-kit',
  'api',
  'auth',
  'login',
  'logout',
  'register',
  'profile',
  'me',
  'null',
  'undefined',
  'anonymous',
  'guest',
  'owner',
  'superuser',
  'webmaster',
  'postmaster',
  'no-reply',
  'noreply',
  'mailer-daemon'
]);

/** Canonical username form: NFKC-normalized, trimmed, and lowercased. */
export const normalizeUsername = (value: string): string =>
  value.normalize('NFKC').trim().toLowerCase();

export const isValidUsername = (value: string): boolean => {
  const normalized = normalizeUsername(value);
  return USERNAME_PATTERN.test(normalized) && !RESERVED_USERNAMES.has(normalized);
};

export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 72;

export const normalizePassword = (value: string): string => value.normalize('NFKC');

/**
 * Small local breached/common-password screen. Deliberately kept lowercase and
 * punctuation-insensitive so trivial variants (`P@ssw0rd1`, `password123!`)
 * are rejected without an external service call.
 */
const COMMON_PASSWORDS = new Set([
  'password',
  'password1',
  'password12',
  'password123',
  'password1234',
  'passw0rd',
  'passw0rd1',
  'pssword',
  'pssword1',
  'pssw0rd',
  'pssw0rd1',
  '12345678',
  '123456789',
  '1234567890',
  'qwerty123',
  'qwertyuiop',
  'qwerty1234',
  'letmein1',
  'welcome1',
  'welcome123',
  'admin123',
  'administrator1',
  'iloveyou1',
  'abc12345',
  'monkey123',
  'dragon123',
  'football1',
  'baseball1',
  'sunshine1',
  'princess1',
  'trustno1',
  'changeme1',
  'secret123',
  'login123',
  'test1234'
]);

const canonicalCommonForm = (value: string): string => {
  const normalized = normalizePassword(value).toLowerCase();
  return normalized.replace(/[^a-z0-9]/g, '');
};

export const isCommonPassword = (value: string): boolean => {
  const canonical = canonicalCommonForm(value);
  if (COMMON_PASSWORDS.has(canonical)) return true;
  // Reject `password` + any short suffix of digits/symbols without needing an
  // exhaustive list (for example `Password2026!`).
  return /^password[0-9]{0,6}$/.test(canonical);
};

export const validatePasswordPolicy = (value: string): string | null => {
  const normalized = normalizePassword(value);
  if (normalized.length < PASSWORD_MIN_LENGTH) {
    return `Password must be at least ${PASSWORD_MIN_LENGTH} characters`;
  }
  if (
    normalized.length > PASSWORD_MAX_LENGTH ||
    Buffer.byteLength(normalized, 'utf8') > PASSWORD_MAX_LENGTH
  ) {
    return `Password must be at most ${PASSWORD_MAX_LENGTH} characters`;
  }
  if (!/[A-Z]/.test(normalized)) {
    return 'Password must contain at least one uppercase letter';
  }
  if (!/\d/.test(normalized)) {
    return 'Password must contain at least one digit';
  }
  if (isCommonPassword(normalized)) {
    return 'Password is too common. Please choose a less predictable password';
  }
  return null;
};

/**
 * Explicit allowlist DTO for every public service response. Secret material
 * (password hash, verification/reset token hashes, lockout state) never
 * crosses the public boundary.
 */
const PUBLIC_USER_FIELDS = [
  'id',
  'username',
  'email',
  'bio',
  'phoneNumber',
  'gender',
  'avatar',
  'provider',
  'isVerified',
  'googleId',
  'githubId',
  'lastLogin',
  'lastIp',
  'createdAt',
  'updatedAt'
] as const satisfies ReadonlyArray<keyof PublicUser>;

export const toPublicUser = (user: User): PublicUser =>
  Object.fromEntries(
    PUBLIC_USER_FIELDS.map((field) => [field, user[field]])
  ) as unknown as PublicUser;
