import type { RequestHandler } from 'express';
import { sendError } from '../helpers/api.helper.js';
import { parseCookieHeader } from '../helpers/request.helper.js';

/**
 * Parses the `Cookie` header into `req.cookies` and rejects requests that
 * repeat a cookie name. Standard parsers silently keep the first or last
 * duplicate, which allows cookie shadowing across paths or sibling domains.
 */
export const createStrictCookieParser = (): RequestHandler => {
  return (req, res, next) => {
    const { cookies, duplicateNames } = parseCookieHeader(req.get('cookie'));

    if (duplicateNames.length > 0) {
      sendError(res, 'Duplicate cookie names are not allowed', 400);
      return;
    }

    req.cookies = cookies;
    next();
  };
};
