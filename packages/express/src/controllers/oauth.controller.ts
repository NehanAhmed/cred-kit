import {
  AuthError,
  findOrCreateOAuthUser,
  linkOAuthAccount,
  oauthCallback as completeOAuthCallback
} from '@cred-kit/core';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import type { RequestHandler } from 'express';
import {
  createCoreAuthConfig,
  type CredOAuthProviderConfig,
  type ResolvedCredExpressConfig
} from '../config.js';
import {
  clearAuthCookies,
  clearOAuthStateCookie,
  OAUTH_STATE_COOKIE,
  setAuthCookies,
  setOAuthStateCookie
} from '../helpers/cookie.helper.js';
import {
  buildGitHubAuthorizationUrl,
  buildGoogleAuthorizationUrl,
  createOAuthLinkState,
  fetchGitHubProfile,
  fetchGoogleProfile,
  isOAuthLinkState,
  verifyOAuthLinkState,
  type OAuthProfile
} from '../helpers/oauth.helper.js';
import { getAuthenticatedUser, getRequestContext, readCookie } from '../helpers/request.helper.js';
import type { CredCoreDeps, CredOAuthProvider } from '../types.js';

export interface CredOAuthController {
  startGoogle: RequestHandler;
  startGoogleLink: RequestHandler;
  callbackGoogle: RequestHandler;
  startGitHub: RequestHandler;
  startGitHubLink: RequestHandler;
  callbackGitHub: RequestHandler;
}

const readQueryString = (value: unknown): string | undefined =>
  typeof value === 'string' && value !== '' ? value : undefined;

const timingSafeStringEqual = (left: string, right: string): boolean => {
  const leftBuffer = Buffer.from(left);
  const rightBuffer = Buffer.from(right);

  return leftBuffer.length === rightBuffer.length && timingSafeEqual(leftBuffer, rightBuffer);
};

export const createOAuthController = (
  config: ResolvedCredExpressConfig,
  deps: CredCoreDeps
): CredOAuthController => {
  const authConfig = createCoreAuthConfig(config);
  const providerOptions = {
    backendUrl: config.backendUrl,
    basePath: config.basePath
  };

  const loginRedirect = (error: string): string => `${config.clientUrl}/login?error=${error}`;

  const start =
    (provider: CredOAuthProvider, mode: 'login' | 'link'): RequestHandler =>
    (_req, res) => {
      const credentials = config.oauth[provider];

      if (!credentials) {
        res.redirect(loginRedirect(`${provider}_auth_failed`));
        return;
      }

      let state: string;
      if (mode === 'link') {
        const user = getAuthenticatedUser(res);
        state = createOAuthLinkState(user.id, provider, config.jwtSecret);
      } else {
        state = randomBytes(32).toString('hex');
      }

      setOAuthStateCookie(res, state, config);

      const authorizationUrl =
        provider === 'google'
          ? buildGoogleAuthorizationUrl(credentials, providerOptions, state)
          : buildGitHubAuthorizationUrl(credentials, providerOptions, state);

      res.redirect(authorizationUrl);
    };

  const fetchProfile = (
    provider: CredOAuthProvider,
    credentials: CredOAuthProviderConfig,
    code: string
  ): Promise<OAuthProfile> =>
    provider === 'google'
      ? fetchGoogleProfile(credentials, providerOptions, code)
      : fetchGitHubProfile(credentials, providerOptions, code);

  const callback =
    (provider: CredOAuthProvider): RequestHandler =>
    async (req, res) => {
      const cookieState = readCookie(req, OAUTH_STATE_COOKIE);
      const queryState = readQueryString(req.query.state);

      const isLinkFlow = cookieState !== undefined && isOAuthLinkState(cookieState);
      const failureRedirect = (reason: string): string =>
        isLinkFlow ? loginRedirect('oauth_link_failed') : loginRedirect(reason);

      if (!cookieState || !queryState || !timingSafeStringEqual(cookieState, queryState)) {
        res.redirect(loginRedirect('oauth_state_mismatch'));
        return;
      }

      clearOAuthStateCookie(res, config);

      const linkState = isLinkFlow
        ? verifyOAuthLinkState(cookieState, provider, config.jwtSecret)
        : null;
      if (isLinkFlow && !linkState) {
        res.redirect(loginRedirect('oauth_state_mismatch'));
        return;
      }

      const credentials = config.oauth[provider];
      if (!credentials) {
        res.redirect(failureRedirect(`${provider}_auth_failed`));
        return;
      }

      // The user cancelled or the provider rejected the request.
      if (readQueryString(req.query.error) !== undefined) {
        res.redirect(failureRedirect(`${provider}_auth_failed`));
        return;
      }

      const code = readQueryString(req.query.code);
      if (!code) {
        res.redirect(failureRedirect(`${provider}_auth_failed`));
        return;
      }

      let profile: OAuthProfile;
      try {
        profile = await fetchProfile(provider, credentials, code);
      } catch (error) {
        config.logger.error(`@cred-kit/express: ${provider} OAuth authentication failed`, error);
        res.redirect(failureRedirect(`${provider}_auth_failed`));
        return;
      }

      if (linkState) {
        try {
          await linkOAuthAccount(
            {
              userId: linkState.userId,
              provider,
              profileId: profile.profileId
            },
            deps,
            getRequestContext(req)
          );
        } catch (error) {
          config.logger.error(`@cred-kit/express: ${provider} OAuth link failed`, error);
          res.redirect(failureRedirect(`${provider}_auth_failed`));
          return;
        }

        // Linking advances tokenVersion and revokes refresh tokens, so the
        // browser must sign in again with a fresh session.
        clearAuthCookies(res, config);
        res.redirect(`${config.clientUrl}/login?linked=${provider}`);
        return;
      }

      try {
        const user = await findOrCreateOAuthUser(
          {
            provider,
            profileId: profile.profileId,
            email: profile.email,
            displayName: profile.displayName,
            avatar: profile.avatar,
            isEmailVerified: profile.isEmailVerified
          },
          deps,
          config.core
        );

        const result = await completeOAuthCallback(
          {
            user: {
              id: user.id,
              email: user.email,
              username: user.username,
              provider: user.provider
            },
            provider,
            profileId: profile.profileId
          },
          deps,
          authConfig,
          getRequestContext(req)
        );

        // A callback is reached through a cross-site redirect, so the auth
        // cookies must use `lax` rather than the standard `strict` policy.
        setAuthCookies(res, result, config, 'lax');

        res.redirect(`${config.clientUrl}/auth/callback`);
      } catch (error) {
        config.logger.error(`@cred-kit/express: ${provider} OAuth callback failed`, error);
        const reason =
          error instanceof AuthError && error.code === 'OAUTH_ACCOUNT_EXISTS'
            ? 'oauth_account_exists'
            : 'oauth_failed';
        res.redirect(loginRedirect(reason));
      }
    };

  return {
    startGoogle: start('google', 'login'),
    startGoogleLink: start('google', 'link'),
    callbackGoogle: callback('google'),
    startGitHub: start('github', 'login'),
    startGitHubLink: start('github', 'link'),
    callbackGitHub: callback('github')
  };
};
