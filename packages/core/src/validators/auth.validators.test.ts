import { describe, it, expect } from 'vitest';
import {
  registerSchema,
  loginSchema,
  passwordForgotSchema,
  passwordResetSchema,
  profileSchema,
  passwordChangeSchema,
  resendVerificationSchema
} from './auth.validators.js';

const validRegistration = {
  username: 'testuser',
  email: 'test@example.com',
  password: 'SecurePass1'
};

describe('registerSchema', () => {
  it('accepts a valid registration', () => {
    expect(registerSchema.safeParse(validRegistration).success).toBe(true);
  });

  it('rejects a missing username', () => {
    const { username: _, ...rest } = validRegistration;
    expect(registerSchema.safeParse(rest).success).toBe(false);
  });

  it('rejects a short username (< 3)', () => {
    expect(registerSchema.safeParse({ ...validRegistration, username: 'ab' }).success).toBe(false);
  });

  it('rejects a long username (> 30)', () => {
    expect(
      registerSchema.safeParse({ ...validRegistration, username: 'a'.repeat(31) }).success
    ).toBe(false);
  });

  it('rejects an invalid email', () => {
    expect(registerSchema.safeParse({ ...validRegistration, email: 'not-an-email' }).success).toBe(
      false
    );
  });

  it('rejects a short password (< 8)', () => {
    expect(registerSchema.safeParse({ ...validRegistration, password: 'Ab1' }).success).toBe(false);
  });

  it('rejects a password without an uppercase letter', () => {
    expect(
      registerSchema.safeParse({ ...validRegistration, password: 'password123' }).success
    ).toBe(false);
  });

  it('rejects a password without a digit', () => {
    expect(registerSchema.safeParse({ ...validRegistration, password: 'Passworddd' }).success).toBe(
      false
    );
  });

  it('accepts passwords between 31 and 72 characters', () => {
    expect(
      registerSchema.safeParse({
        ...validRegistration,
        password: '12345678901234567890123456789A'
      }).success
    ).toBe(true);
    expect(
      registerSchema.safeParse({ ...validRegistration, password: `${'a'.repeat(70)}A1` }).success
    ).toBe(true);
  });

  it('rejects passwords longer than 72 characters or bytes', () => {
    expect(
      registerSchema.safeParse({ ...validRegistration, password: `${'a'.repeat(71)}A1` }).success
    ).toBe(false);
    // 21 characters but 75 UTF-8 bytes (3 + 18 * 4).
    expect(
      registerSchema.safeParse({ ...validRegistration, password: `Aa1${'😀'.repeat(18)}` }).success
    ).toBe(false);
  });

  it('rejects common passwords and punctuation variants', () => {
    for (const password of ['Password123!', 'P@ssw0rd1', 'p@ssword1', 'Password1234']) {
      expect(registerSchema.safeParse({ ...validRegistration, password }).success, password).toBe(
        false
      );
    }
  });

  it('NFKC-normalizes passwords before validating and returning them', () => {
    const result = registerSchema.safeParse({
      ...validRegistration,
      password: 'ＱｕａｒｔｚＬｉｏｎ９'
    });

    expect(result.success).toBe(true);
    if (result.success) expect(result.data.password).toBe('QuartzLion9');
  });

  it('canonicalizes usernames and rejects reserved names', () => {
    const result = registerSchema.safeParse({ ...validRegistration, username: ' Alice_01 ' });

    expect(result.success).toBe(true);
    if (result.success) expect(result.data.username).toBe('alice_01');

    for (const username of ['Admin', 'cred-kit', 'root', 'bad name', 'bad@name']) {
      expect(registerSchema.safeParse({ ...validRegistration, username }).success, username).toBe(
        false
      );
    }
  });

  it('rejects an invalid gender', () => {
    expect(registerSchema.safeParse({ ...validRegistration, gender: 'alien' }).success).toBe(false);
  });

  it('accepts optional profile fields and strips unknown ones', () => {
    const result = registerSchema.safeParse({
      ...validRegistration,
      bio: 'A short bio',
      phoneNumber: '1234567890',
      gender: 'male',
      role: 'admin'
    });

    expect(result.success).toBe(true);
    if (result.success) expect(result.data).not.toHaveProperty('role');
  });
});

describe('loginSchema', () => {
  it('accepts email + password', () => {
    expect(loginSchema.safeParse({ email: 'test@example.com', password: 'x' }).success).toBe(true);
  });

  it('accepts username + password', () => {
    expect(loginSchema.safeParse({ username: 'testuser', password: 'x' }).success).toBe(true);
  });

  it('rejects missing both email and username', () => {
    expect(loginSchema.safeParse({ password: 'x' }).success).toBe(false);
  });

  it('rejects a missing password', () => {
    expect(loginSchema.safeParse({ email: 'test@example.com' }).success).toBe(false);
  });

  it('accepts passwords up to 128 characters and rejects longer ones', () => {
    expect(
      loginSchema.safeParse({ email: 'test@example.com', password: 'x'.repeat(128) }).success
    ).toBe(true);
    expect(
      loginSchema.safeParse({ email: 'test@example.com', password: 'x'.repeat(129) }).success
    ).toBe(false);
  });

  it('canonicalizes usernames', () => {
    const result = loginSchema.safeParse({ username: ' TestUser ', password: 'x' });

    expect(result.success).toBe(true);
    if (result.success) expect(result.data.username).toBe('testuser');
  });
});

describe('passwordForgotSchema', () => {
  it('accepts a valid email', () => {
    expect(passwordForgotSchema.safeParse({ email: 'test@example.com' }).success).toBe(true);
  });

  it('rejects an invalid email format', () => {
    expect(passwordForgotSchema.safeParse({ email: 'not-an-email' }).success).toBe(false);
  });

  it('rejects a missing email', () => {
    expect(passwordForgotSchema.safeParse({}).success).toBe(false);
  });
});

describe('passwordResetSchema', () => {
  it('accepts a reset token and strong password', () => {
    expect(
      passwordResetSchema.safeParse({ token: 'lookup.secret', password: 'SecurePass1' }).success
    ).toBe(true);
  });

  it('rejects a missing or empty token', () => {
    expect(passwordResetSchema.safeParse({ password: 'SecurePass1' }).success).toBe(false);
    expect(passwordResetSchema.safeParse({ token: '', password: 'SecurePass1' }).success).toBe(
      false
    );
  });

  it('rejects a password shorter than 8 characters', () => {
    expect(passwordResetSchema.safeParse({ token: 'lookup.secret', password: 'Ab1' }).success).toBe(
      false
    );
  });

  it('rejects a password without an uppercase letter', () => {
    expect(
      passwordResetSchema.safeParse({ token: 'lookup.secret', password: 'password123' }).success
    ).toBe(false);
  });

  it('rejects a password without a digit', () => {
    expect(
      passwordResetSchema.safeParse({ token: 'lookup.secret', password: 'Passworddd' }).success
    ).toBe(false);
  });

  it('rejects a missing password', () => {
    expect(passwordResetSchema.safeParse({ token: 'lookup.secret' }).success).toBe(false);
  });
});

describe('resendVerificationSchema', () => {
  it('accepts a valid email', () => {
    expect(resendVerificationSchema.safeParse({ email: 'test@example.com' }).success).toBe(true);
  });

  it('rejects an invalid or missing email', () => {
    expect(resendVerificationSchema.safeParse({ email: 'not-an-email' }).success).toBe(false);
    expect(resendVerificationSchema.safeParse({}).success).toBe(false);
  });
});

describe('profileSchema', () => {
  it('accepts valid partial updates', () => {
    expect(
      profileSchema.safeParse({
        username: 'newname',
        bio: 'Updated bio text',
        phoneNumber: '0987654321',
        gender: 'female'
      }).success
    ).toBe(true);
  });

  it('accepts an empty update (all fields optional)', () => {
    expect(profileSchema.safeParse({}).success).toBe(true);
  });

  it('rejects a short username (< 3)', () => {
    expect(profileSchema.safeParse({ username: 'ab' }).success).toBe(false);
  });

  it('rejects a long username (> 30)', () => {
    expect(profileSchema.safeParse({ username: 'a'.repeat(31) }).success).toBe(false);
  });

  it('rejects an invalid gender', () => {
    expect(profileSchema.safeParse({ gender: 'alien' }).success).toBe(false);
  });

  it('rejects a phone number outside 10-15 digits', () => {
    expect(profileSchema.safeParse({ phoneNumber: '12345' }).success).toBe(false);
    expect(profileSchema.safeParse({ phoneNumber: '12345678901234567890' }).success).toBe(false);
  });

  it('rejects a bio shorter than 3 characters', () => {
    expect(profileSchema.safeParse({ bio: 'ab' }).success).toBe(false);
  });

  it('canonicalizes usernames and rejects reserved or disallowed names', () => {
    const result = profileSchema.safeParse({ username: ' NewName_1 ' });
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.username).toBe('newname_1');

    for (const username of ['Admin', 'support', 'bad name', 'a'.repeat(31)]) {
      expect(profileSchema.safeParse({ username }).success, username).toBe(false);
    }
  });
});

describe('passwordChangeSchema', () => {
  it('accepts current + new password', () => {
    expect(
      passwordChangeSchema.safeParse({
        currentPassword: 'CurrentPass1',
        newPassword: 'NewPassword1'
      }).success
    ).toBe(true);
  });

  it('rejects a missing currentPassword', () => {
    expect(passwordChangeSchema.safeParse({ newPassword: 'NewPassword1' }).success).toBe(false);
  });

  it('rejects a weak newPassword', () => {
    expect(
      passwordChangeSchema.safeParse({ currentPassword: 'CurrentPass1', newPassword: 'Ab1' })
        .success
    ).toBe(false);
  });

  it('bounds currentPassword to 128 characters and rejects common new passwords', () => {
    expect(
      passwordChangeSchema.safeParse({
        currentPassword: 'x'.repeat(128),
        newPassword: 'NewPassword1'
      }).success
    ).toBe(true);
    expect(
      passwordChangeSchema.safeParse({
        currentPassword: 'x'.repeat(129),
        newPassword: 'NewPassword1'
      }).success
    ).toBe(false);
    expect(
      passwordChangeSchema.safeParse({
        currentPassword: 'CurrentPass1',
        newPassword: 'P@ssw0rd1'
      }).success
    ).toBe(false);
  });
});
