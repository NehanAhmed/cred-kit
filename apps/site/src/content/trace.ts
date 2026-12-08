export type TraceRow = {
  readonly method: 'POST';
  readonly path: string;
  readonly status: 200 | 401;
  readonly note: string;
};

export const traceRows: readonly TraceRow[] = [
  {
    method: 'POST',
    path: '/api/auth/login',
    status: 200,
    note: 'access + refresh cookies set'
  },
  {
    method: 'POST',
    path: '/api/auth/refresh',
    status: 200,
    note: 'refresh token rotated'
  },
  {
    method: 'POST',
    path: '/api/auth/refresh',
    status: 401,
    note: 'replay detected — token family revoked'
  }
];

export const traceDescription =
  'Illustrative request log: a login succeeds with 200, a refresh rotates the token with 200, and replaying the old refresh token returns 401 and revokes the token family.';
