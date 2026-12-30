import * as z from 'zod';
import {
  isCommonPassword,
  isValidUsername,
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  normalizePassword,
  normalizeUsername
} from '../helpers/user.helper.js';

const bioSchema = z.string().min(3).max(200).optional();
const phoneSchema = z
  .string()
  .regex(/^\d{10,15}$/, 'Phone number must contain 10-15 digits')
  .optional();
const genderSchema = z.enum(['male', 'female', 'other']).optional();

/**
 * Canonical usernames are trimmed, NFKC-normalized, lowercase, and limited to
 * the `[a-z0-9_.-]` allowlist with a reserved-name blocklist.
 */
export const usernameSchema = z.string().transform(normalizeUsername).refine(isValidUsername, {
  message:
    'Username must be 3-30 characters using only letters, numbers, ".", "_", or "-", and must not be reserved'
});

export const passwordSchema = z
  .string()
  .transform(normalizePassword)
  .pipe(
    z
      .string()
      .min(PASSWORD_MIN_LENGTH, `Password must be at least ${PASSWORD_MIN_LENGTH} characters`)
      .max(PASSWORD_MAX_LENGTH, `Password must be at most ${PASSWORD_MAX_LENGTH} characters`)
      .refine(
        (value) => Buffer.byteLength(value, 'utf8') <= PASSWORD_MAX_LENGTH,
        `Password must be at most ${PASSWORD_MAX_LENGTH} bytes`
      )
      .regex(/[A-Z]/, 'Password must contain at least one uppercase letter')
      .regex(/\d/, 'Password must contain at least one digit')
      .refine(
        (value) => !isCommonPassword(value),
        'Password is too common. Please choose a less predictable password'
      )
  );

export const loginSchema = z
  .object({
    email: z.email().optional(),
    username: z.string().transform(normalizeUsername).pipe(z.string().min(1).max(30)).optional(),
    password: z.string().min(1).max(128)
  })
  .refine((d) => d.email || d.username, { message: 'Email or username is required' });

export const passwordForgotSchema = z.object({
  email: z.email()
});

export const passwordResetSchema = z.object({
  token: z.string().min(1, 'Reset token is required'),
  password: passwordSchema
});

export const resendVerificationSchema = z.object({
  email: z.email()
});

export const profileSchema = z.object({
  username: usernameSchema.optional(),
  bio: bioSchema,
  phoneNumber: phoneSchema,
  gender: genderSchema
});

export const registerSchema = z.object({
  username: usernameSchema,
  email: z.email(),
  password: passwordSchema,
  bio: bioSchema,
  phoneNumber: phoneSchema,
  gender: z.enum(['male', 'female', 'other']).optional()
});

export const passwordChangeSchema = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: passwordSchema
});

export const deleteAccountSchema = z
  .object({
    password: z.string().min(1).max(128).optional(),
    confirm: z.boolean().optional()
  })
  .default({});
