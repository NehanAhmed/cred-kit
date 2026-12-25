export type OAuthProvider = 'local' | 'google' | 'github';

/**
 * The user object handed over by an OAuth strategy after authentication
 * (the adapter equivalent of `req.user` in the Express controller).
 */
export interface OAuthUser {
  id?: string;
  email?: string;
  username?: string;
  provider?: OAuthProvider;
}

export interface FindOrCreateOAuthUserInput {
  provider: 'google' | 'github';
  profileId: string;
  email?: string;
  displayName?: string;
  avatar?: string;
  /**
   * Whether the provider has verified ownership of `email`. Creating or
   * identifying an account requires a provider-verified, non-synthetic email.
   */
  isEmailVerified: boolean;
}

export interface OAuthCallbackInput {
  user?: OAuthUser | null;
  /** The provider used for the current login, which may differ from the linked account's stored provider. */
  provider: 'google' | 'github';
  /** Provider subject id that must match the stored identity before issuing tokens. */
  profileId: string;
}

export interface OAuthCallbackResult {
  accessToken: string;
  refreshToken: string;
  user: { id: string; email: string; username: string; provider?: OAuthProvider };
}
