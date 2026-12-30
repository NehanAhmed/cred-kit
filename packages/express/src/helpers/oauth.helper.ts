import crypto from 'node:crypto';
import type { CredOAuthProviderConfig } from '../config.js';
import type { CredOAuthProvider } from '../types.js';
import { OAUTH_STATE_TTL_MS } from './cookie.helper.js';
import { oauthCallbackUrl } from './path.helper.js';

const OAUTH_REQUEST_TIMEOUT_MS = 10_000;
const OAUTH_LINK_STATE_PREFIX = 'link';

const GOOGLE_AUTHORIZE_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const GOOGLE_USERINFO_URL = 'https://www.googleapis.com/oauth2/v3/userinfo';

const GITHUB_AUTHORIZE_URL = 'https://github.com/login/oauth/authorize';
const GITHUB_TOKEN_URL = 'https://github.com/login/oauth/access_token';
const GITHUB_API_URL = 'https://api.github.com';

export interface OAuthProfile {
  provider: CredOAuthProvider;
  profileId: string;
  email?: string;
  displayName: string;
  avatar?: string;
  /** True only when the provider has verified ownership of `email`. */
  isEmailVerified: boolean;
}

/** Raised for provider-side failures (network, token exchange, profile fetch). */
export class OAuthProviderError extends Error {
  constructor(
    public readonly provider: CredOAuthProvider,
    message: string,
    options: { cause?: unknown } = {}
  ) {
    super(`@cred-kit/express: ${provider} OAuth ${message}`, options);
    this.name = 'OAuthProviderError';
  }
}

const request = async (
  provider: CredOAuthProvider,
  url: string,
  init: RequestInit
): Promise<Response> => {
  try {
    return await fetch(url, {
      ...init,
      signal: AbortSignal.timeout(OAUTH_REQUEST_TIMEOUT_MS)
    });
  } catch (error) {
    throw new OAuthProviderError(provider, 'request failed', { cause: error });
  }
};

const readJson = async <T>(
  provider: CredOAuthProvider,
  label: string,
  response: Response
): Promise<T> => {
  if (!response.ok) {
    throw new OAuthProviderError(provider, `${label} failed with status ${response.status}`);
  }

  try {
    return (await response.json()) as T;
  } catch (error) {
    throw new OAuthProviderError(provider, `${label} returned invalid JSON`, { cause: error });
  }
};

/** Generates a high-entropy PKCE code verifier (RFC 7636). */
export const generateOAuthCodeVerifier = (): string => crypto.randomBytes(32).toString('base64url');

/** Derives the S256 PKCE code challenge for an authorization request. */
export const createOAuthCodeChallenge = (verifier: string): string =>
  crypto.createHash('sha256').update(verifier).digest('base64url');

export const buildGoogleAuthorizationUrl = (
  credentials: CredOAuthProviderConfig,
  options: { backendUrl: string; basePath: string },
  state: string,
  codeChallenge: string
): string => {
  const url = new URL(GOOGLE_AUTHORIZE_URL);
  url.search = new URLSearchParams({
    client_id: credentials.clientId,
    redirect_uri: oauthCallbackUrl(options.backendUrl, options.basePath, 'google'),
    response_type: 'code',
    scope: 'openid email profile',
    state,
    code_challenge: codeChallenge,
    code_challenge_method: 'S256',
    access_type: 'online',
    prompt: 'select_account'
  }).toString();

  return url.toString();
};

export const buildGitHubAuthorizationUrl = (
  credentials: CredOAuthProviderConfig,
  options: { backendUrl: string; basePath: string },
  state: string,
  codeChallenge: string
): string => {
  const url = new URL(GITHUB_AUTHORIZE_URL);
  url.search = new URLSearchParams({
    client_id: credentials.clientId,
    redirect_uri: oauthCallbackUrl(options.backendUrl, options.basePath, 'github'),
    scope: 'user:email',
    state,
    code_challenge: codeChallenge,
    code_challenge_method: 'S256'
  }).toString();

  return url.toString();
};

const exchangeGoogleCode = async (
  credentials: CredOAuthProviderConfig,
  options: { backendUrl: string; basePath: string },
  code: string,
  codeVerifier: string
): Promise<string> => {
  const response = await request('google', GOOGLE_TOKEN_URL, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/x-www-form-urlencoded'
    },
    body: new URLSearchParams({
      client_id: credentials.clientId,
      client_secret: credentials.clientSecret,
      redirect_uri: oauthCallbackUrl(options.backendUrl, options.basePath, 'google'),
      grant_type: 'authorization_code',
      code,
      code_verifier: codeVerifier
    }).toString()
  });

  const data = await readJson<{ access_token?: unknown; error?: unknown }>(
    'google',
    'token exchange',
    response
  );

  if (typeof data.access_token !== 'string' || data.access_token === '') {
    const detail = typeof data.error === 'string' ? `: ${data.error}` : '';
    throw new OAuthProviderError('google', `token exchange failed${detail}`);
  }

  return data.access_token;
};

export const fetchGoogleProfile = async (
  credentials: CredOAuthProviderConfig,
  options: { backendUrl: string; basePath: string },
  code: string,
  codeVerifier: string
): Promise<OAuthProfile> => {
  const accessToken = await exchangeGoogleCode(credentials, options, code, codeVerifier);

  const response = await request('google', GOOGLE_USERINFO_URL, {
    headers: {
      Accept: 'application/json',
      Authorization: `Bearer ${accessToken}`
    }
  });

  const data = await readJson<{
    sub?: unknown;
    email?: unknown;
    email_verified?: unknown;
    name?: unknown;
    picture?: unknown;
  }>('google', 'user profile request', response);

  if (typeof data.sub !== 'string' || data.sub === '') {
    throw new OAuthProviderError('google', 'profile response did not contain a subject id');
  }

  const email =
    typeof data.email === 'string' && data.email.trim() !== '' ? data.email.trim() : undefined;
  const displayName =
    typeof data.name === 'string' && data.name.trim() !== ''
      ? data.name.trim()
      : (email?.split('@')[0] ?? 'user');
  const avatar =
    typeof data.picture === 'string' && data.picture.trim() !== ''
      ? data.picture.trim()
      : undefined;

  return {
    provider: 'google',
    profileId: data.sub,
    email,
    displayName,
    avatar,
    isEmailVerified: email !== undefined && data.email_verified === true
  };
};

const exchangeGitHubCode = async (
  credentials: CredOAuthProviderConfig,
  options: { backendUrl: string; basePath: string },
  code: string,
  codeVerifier: string
): Promise<string> => {
  const response = await request('github', GITHUB_TOKEN_URL, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/x-www-form-urlencoded'
    },
    body: new URLSearchParams({
      client_id: credentials.clientId,
      client_secret: credentials.clientSecret,
      redirect_uri: oauthCallbackUrl(options.backendUrl, options.basePath, 'github'),
      code,
      code_verifier: codeVerifier
    }).toString()
  });

  const data = await readJson<{ access_token?: unknown; error?: unknown }>(
    'github',
    'token exchange',
    response
  );

  if (typeof data.access_token !== 'string' || data.access_token === '') {
    const detail = typeof data.error === 'string' ? `: ${data.error}` : '';
    throw new OAuthProviderError('github', `token exchange failed${detail}`);
  }

  return data.access_token;
};

const githubHeaders = (accessToken: string): Record<string, string> => ({
  Accept: 'application/vnd.github+json',
  Authorization: `Bearer ${accessToken}`,
  'User-Agent': 'cred-kit-express',
  'X-GitHub-Api-Version': '2022-11-28'
});

interface GitHubUserResponse {
  id?: unknown;
  login?: unknown;
  name?: unknown;
  avatar_url?: unknown;
}

interface GitHubEmailResponse {
  email?: unknown;
  primary?: unknown;
  verified?: unknown;
}

/**
 * Reads the verified primary email, falling back to any verified address.
 * GitHub's `/user` endpoint may expose an unverified public email, so it is
 * deliberately ignored for account linking.
 */
const fetchGitHubVerifiedEmail = async (accessToken: string): Promise<string | undefined> => {
  try {
    const response = await request('github', `${GITHUB_API_URL}/user/emails`, {
      headers: githubHeaders(accessToken)
    });

    if (!response.ok) return undefined;

    const emails = (await response.json()) as unknown;
    if (!Array.isArray(emails)) return undefined;

    const entries = emails.filter(
      (entry): entry is GitHubEmailResponse => typeof entry === 'object' && entry !== null
    );
    const selected =
      entries.find((entry) => entry.primary === true && entry.verified === true) ??
      entries.find((entry) => entry.verified === true);

    return typeof selected?.email === 'string' && selected.email.trim() !== ''
      ? selected.email.trim()
      : undefined;
  } catch {
    // A failed email lookup must never grant an unverified email. The login
    // flow rejects profiles without a provider-verified address.
    return undefined;
  }
};

export const fetchGitHubProfile = async (
  credentials: CredOAuthProviderConfig,
  options: { backendUrl: string; basePath: string },
  code: string,
  codeVerifier: string
): Promise<OAuthProfile> => {
  const accessToken = await exchangeGitHubCode(credentials, options, code, codeVerifier);

  const response = await request('github', `${GITHUB_API_URL}/user`, {
    headers: githubHeaders(accessToken)
  });

  const data = await readJson<GitHubUserResponse>('github', 'user profile request', response);

  if (typeof data.id !== 'number' && typeof data.id !== 'string') {
    throw new OAuthProviderError('github', 'profile response did not contain a user id');
  }

  const profileId = String(data.id);
  const email = await fetchGitHubVerifiedEmail(accessToken);
  const login =
    typeof data.login === 'string' && data.login.trim() !== '' ? data.login.trim() : undefined;
  const displayName =
    typeof data.name === 'string' && data.name.trim() !== ''
      ? data.name.trim()
      : (login ?? email?.split('@')[0] ?? 'user');
  const avatar =
    typeof data.avatar_url === 'string' && data.avatar_url.trim() !== ''
      ? data.avatar_url.trim()
      : undefined;

  return {
    provider: 'github',
    profileId,
    email,
    displayName,
    avatar,
    isEmailVerified: email !== undefined
  };
};

const signLinkStatePayload = (payload: string, secret: string): string =>
  crypto
    .createHmac('sha256', secret)
    .update(`cred-kit:oauth-link-state:${payload}`)
    .digest('base64url');

/**
 * Builds a signed state value for an explicit provider-link flow. The state is
 * bound to the authenticated user, the provider, and a short expiry, so the
 * callback can only link the provider identity to the user who started the
 * flow.
 */
export const createOAuthLinkState = (
  userId: string,
  provider: CredOAuthProvider,
  jwtSecret: string
): string => {
  const payload = Buffer.from(
    JSON.stringify({
      userId,
      provider,
      exp: Date.now() + OAUTH_STATE_TTL_MS,
      nonce: crypto.randomBytes(16).toString('hex')
    })
  ).toString('base64url');
  const signature = signLinkStatePayload(payload, jwtSecret);

  return `${OAUTH_LINK_STATE_PREFIX}.${payload}.${signature}`;
};

export const isOAuthLinkState = (state: string): boolean =>
  state.startsWith(`${OAUTH_LINK_STATE_PREFIX}.`);

export interface OAuthLinkState {
  userId: string;
  provider: CredOAuthProvider;
}

/**
 * Verifies a signed link state and checks that it has not expired and matches
 * the provider handling the callback.
 */
export const verifyOAuthLinkState = (
  state: string,
  provider: CredOAuthProvider,
  jwtSecret: string
): OAuthLinkState | null => {
  const parts = state.split('.');
  if (parts.length !== 3 || parts[0] !== OAUTH_LINK_STATE_PREFIX) return null;

  const [, payload, signature] = parts;
  const expected = signLinkStatePayload(payload, jwtSecret);
  const signatureBuffer = Buffer.from(signature);
  const expectedBuffer = Buffer.from(expected);

  if (
    signatureBuffer.length !== expectedBuffer.length ||
    !crypto.timingSafeEqual(signatureBuffer, expectedBuffer)
  ) {
    return null;
  }

  try {
    const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      userId?: unknown;
      provider?: unknown;
      exp?: unknown;
    };

    if (
      typeof decoded.userId !== 'string' ||
      decoded.userId === '' ||
      decoded.provider !== provider ||
      typeof decoded.exp !== 'number' ||
      decoded.exp <= Date.now()
    ) {
      return null;
    }

    return { userId: decoded.userId, provider };
  } catch {
    return null;
  }
};
