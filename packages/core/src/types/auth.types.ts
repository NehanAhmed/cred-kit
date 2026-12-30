export interface User extends RegisterRequest {
  id: string;
  isVerified: boolean;
  verificationToken: string | null;
  verificationTokenExpires: Date | null;
  /** Public lookup id used to find a user by an opaque verification token. */
  verificationTokenLookup?: string | null;
  /** When the latest verification email was sent; drives resend cooldown. */
  verificationSentAt?: Date | null;
  /** Unverified accounts become reclaimable/deletable after this date. */
  unverifiedExpiresAt?: Date | null;
  /** Incremented whenever existing sessions must be revoked. */
  tokenVersion: number;
  resetPasswordToken: string | null;
  resetPasswordExpires: Date | null;
  /** Public lookup id used to find a user by an opaque reset token. */
  resetPasswordTokenLookup?: string | null;
  googleId?: string;
  githubId?: string;
  provider: 'local' | 'github' | 'google';
  avatar: string | null;
  loginAttempts: number;
  lockoutUntil: Date | null;
  lastLogin: Date | null;
  lastIp: string | null;
  createdAt: Date;
  updatedAt: Date;
  /** Number of verification emails sent in the current hourly window. */
  verificationSendCount?: number;
  /** Start of the current verification send window. */
  verificationSendWindowAt?: Date | null;
  /** When the latest password-reset email was sent; drives cooldown. */
  resetPasswordSentAt?: Date | null;
  /** Number of password-reset emails sent in the current hourly window. */
  resetPasswordSendCount?: number;
  /** Start of the current password-reset send window. */
  resetPasswordSendWindowAt?: Date | null;
}

/**
 * Public user DTO returned by every auth/profile service. Secrets and token
 * hashes never appear here; storage adapters may carry richer `User` records
 * internally.
 */
export interface PublicUser {
  id: string;
  username: string;
  email: string;
  bio?: string;
  phoneNumber?: string;
  gender?: 'male' | 'female' | 'other';
  avatar: string | null;
  provider: 'local' | 'github' | 'google';
  isVerified: boolean;
  googleId?: string;
  githubId?: string;
  lastLogin: Date | null;
  lastIp: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export type RegisterRequest = {
  username: string;
  email: string;
  password: string;
  bio?: string;
  phoneNumber?: string;
  gender?: 'male' | 'female' | 'other';
};

export type LoginRequest = { password: string } & (
  | { email: string; username?: string }
  | { email?: string; username: string }
);
export interface PasswordChangeRequest {
  currentPassword: string;
  newPassword: string;
}

export interface ProfileUpdateRequest {
  username?: string;
  bio?: string;
  phoneNumber?: string;
  gender?: 'male' | 'female' | 'other';
}
export interface JWTPayload {
  id: string;
  email: string;
  username: string;
  tokenType: 'access' | 'refresh';
  tokenVersion: number;
  /** Unique token id (jsonwebtoken `jwtid`). */
  jti: string;
  /** Issuer claim (jsonwebtoken `issuer`). */
  iss: string;
  /** Audience claim (jsonwebtoken `audience`). */
  aud: string | string[];
  iat?: number;
  exp?: number;
}

export interface RefreshTokenData {
  rawToken: string;
  family: string;
  hashedToken: string;
  expiresAt: Date;
  lookupId: string;
}

export interface RefreshToken {
  /** Public lookup id used to find the token before bcrypt verification. */
  lookupId?: string;
  token: string;
  user: string;
  family: string;
  expiresAt: Date;
  consumed: boolean;
  /** User token version in force when this token was issued. */
  tokenVersion?: number;
  /** Encrypted successor raw token returned during the rotation grace window. */
  successorToken?: string | null;
  /** When this token was consumed/rotated (drives the grace window). */
  rotatedAt?: Date | null;
}

/** @deprecated Use `PublicUser`; kept as an alias for existing imports. */
export type UserWithoutPassword = PublicUser;
