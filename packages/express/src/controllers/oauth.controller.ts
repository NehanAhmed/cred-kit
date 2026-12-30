import {
  AuthError,
  findOrCreateOAuthUser,
  linkOAuthAccount,
  oauthCallback as completeOAuthCallback,
  sanitizeErrorForLog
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
  clearOAuthVerifierCookie,
  oauthStateCookieName,
  oauthVerifierCookieName,
  setAuthCookies,
  setOAuthStateCookie,
  setOAuthVerifierCookie
} from '../helpers/cookie.helper.js';
import { rotateCsrfToken } from '../middleware/csrf.middleware.js';
import {
  buildGitHubAuthorizationUrl,
  buildGoogleAuthorizationUrl,
  createOAuthCodeChallenge,
  createOAuthLinkState,
  fetchGitHubProfile,
  fetchGoogleProfile,
  generateOAuthCodeVerifier,
  isOAuthLinkState,
  verifyOAuthLinkState,
  type OAuthProfile
} from '../helpers/oauth.helper.js';
import { getAuthenticatedUser, getRequestContext, readCookie } from '../helpers/request.helper.js';
import { recordSecurityAudit } from '../helpers/security-audit.helper.js';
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
  const securityDeps = {
    auditDatabase: deps.auditDatabase,
    logger: deps.logger ?? config.logger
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

      const codeVerifier = generateOAuthCodeVerifier();
      const codeChallenge = createOAuthCodeChallenge(codeVerifier);

      setOAuthStateCookie(res, state, config);
      setOAuthVerifierCookie(res, codeVerifier, config);

      const authorizationUrl =
        provider === 'google'
          ? buildGoogleAuthorizationUrl(credentials, providerOptions, state, codeChallenge)
          : buildGitHubAuthorizationUrl(credentials, providerOptions, state, codeChallenge);

      res.redirect(authorizationUrl);
    };

  const fetchProfile = (
    provider: CredOAuthProvider,
    credentials: CredOAuthProviderConfig,
    code: string,
    codeVerifier: string
  ): Promise<OAuthProfile> =>
    provider === 'google'
      ? fetchGoogleProfile(credentials, providerOptions, code, codeVerifier)
      : fetchGitHubProfile(credentials, providerOptions, code, codeVerifier);

  const callback =
    (provider: CredOAuthProvider): RequestHandler =>
    async (req, res) => {
      const cookieState = readCookie(req, oauthStateCookieName(config));
      const queryState = readQueryString(req.query.state);
      const codeVerifier = readCookie(req, oauthVerifierCookieName(config));

      const isLinkFlow = cookieState !== undefined && isOAuthLinkState(cookieState);
      const failureRedirect = (reason: string): string =>
        isLinkFlow ? loginRedirect('oauth_link_failed') : loginRedirect(reason);
      const auditStateMismatch = (reason: string): void => {
        recordSecurityAudit(req, securityDeps, 'oauth_state_mismatch', { provider, reason });
      };

      if (!cookieState || !queryState || !timingSafeStringEqual(cookieState, queryState)) {
        auditStateMismatch('Missing or mismatched OAuth state');
        res.redirect(loginRedirect('oauth_state_mismatch'));
        return;
      }

      clearOAuthStateCookie(res, config);
      clearOAuthVerifierCookie(res, config);

      const linkState = isLinkFlow
        ? verifyOAuthLinkState(cookieState, provider, config.jwtSecret)
        : null;
      if (isLinkFlow && !linkState) {
        auditStateMismatch('Invalid or expired OAuth link state');
        res.redirect(loginRedirect('oauth_state_mismatch'));
        return;
      }

      if (!codeVerifier) {
        auditStateMismatch('Missing PKCE code verifier');
        res.redirect(failureRedirect('oauth_state_mismatch'));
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
        profile = await fetchProfile(provider, credentials, code, codeVerifier);
      } catch (error) {
        config.logger.error(
          `@cred-kit/express: ${provider} OAuth authentication failed`,
          sanitizeErrorForLog(error, { requestId: req.credRequestId })
        );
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
          config.logger.error(
            `@cred-kit/express: ${provider} OAuth link failed`,
            sanitizeErrorForLog(error, { requestId: req.credRequestId })
          );
          res.redirect(failureRedirect(`${provider}_auth_failed`));
          return;
        }

        // Linking advances tokenVersion and revokes refresh tokens, so the
        // browser must sign in again with a fresh session.
        clearAuthCookies(res, config);
        rotateCsrfToken(res, config);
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
          config.core,
          getRequestContext(req)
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

        setAuthCookies(res, result, config);
        rotateCsrfToken(res, config);

        res.redirect(`${config.clientUrl}/auth/callback`);
      } catch (error) {
        config.logger.error(
          `@cred-kit/express: ${provider} OAuth callback failed`,
          sanitizeErrorForLog(error, { requestId: req.credRequestId })
        );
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
