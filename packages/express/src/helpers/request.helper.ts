import { AuthError, type JWTPayload } from '@cred-kit/core';
import type { Request, Response } from 'express';
import type { CredLocals, CredRequestContext } from '../types.js';

/** Extracts the audit context forwarded to every core service call. */
export const getRequestContext = (req: Request): CredRequestContext => ({
  ip: req.ip,
  userAgent: req.get('user-agent') ?? undefined,
  requestId: req.credRequestId
});

export interface ParsedCookieHeader {
  cookies: Record<string, string>;
  duplicateNames: string[];
}

/**
 * Parses a `Cookie` request header while detecting duplicate cookie names.
 * Duplicate names are rejected rather than resolved by first/last-wins, which
 * prevents cookie shadowing from sibling subdomains or multiple paths.
 */
export const parseCookieHeader = (header: string | undefined): ParsedCookieHeader => {
  const cookies: Record<string, string> = {};
  const duplicateNames = new Set<string>();

  if (header === undefined || header === '') {
    return { cookies, duplicateNames: [] };
  }

  for (const part of header.split(';')) {
    const separator = part.indexOf('=');
    if (separator === -1) continue;

    const name = part.slice(0, separator).trim();
    if (name === '') continue;

    const rawValue = part.slice(separator + 1).trim();
    let value = rawValue;
    try {
      value = decodeURIComponent(rawValue);
    } catch {
      value = rawValue;
    }

    if (Object.prototype.hasOwnProperty.call(cookies, name)) {
      duplicateNames.add(name);
      continue;
    }

    cookies[name] = value;
  }

  return { cookies, duplicateNames: [...duplicateNames] };
};

/**
 * Reads a cookie as a string. `cookie-parser` types cookies as `any`, so this
 * normalizes missing, empty, and non-string values to `undefined` instead of
 * letting them reach core as malformed tokens.
 *
 * The raw `Cookie` header is always parsed (with duplicate rejection) so the
 * exported auth guard works even when the host mounted a cookie parser that
 * silently keeps only the first duplicate value.
 */
export const readCookie = (req: Request, name: string): string | undefined => {
  const header = typeof req.get === 'function' ? req.get('cookie') : undefined;

  if (header !== undefined) {
    const { cookies, duplicateNames } = parseCookieHeader(header);
    if (duplicateNames.includes(name)) return undefined;
    const value = cookies[name];
    return typeof value === 'string' && value !== '' ? value : undefined;
  }

  const cookies = req.cookies as Record<string, unknown> | undefined;
  if (cookies !== undefined && cookies !== null) {
    const value = cookies[name];
    return typeof value === 'string' && value !== '' ? value : undefined;
  }

  return undefined;
};

/**
 * Express types a route parameter as `string | string[]`; `:token` routes are
 * always single-valued, but normalizing here keeps the controller free of the
 * framework's broad ParamsDictionary type.
 */
export const readRouteParam = (value: string | string[] | undefined): string => {
  if (typeof value === 'string') return value;

  return Array.isArray(value) && typeof value[0] === 'string' ? value[0] : '';
};

export const setAuthenticatedUser = (res: Response, user: JWTPayload): void => {
  (res.locals as CredLocals).credUser = user;
};

/**
 * Returns the user attached by the auth middleware. Routes that use this are
 * always mounted behind `requireAuth`, so a missing user means the middleware
 * chain was assembled incorrectly.
 */
export const getAuthenticatedUser = (res: Response): JWTPayload => {
  const user = (res.locals as CredLocals).credUser;

  if (!user) {
    throw new AuthError('INVALID_TOKEN', 'Unauthorized', 401);
  }

  return user;
};
