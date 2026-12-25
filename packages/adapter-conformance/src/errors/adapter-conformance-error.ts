/** Which storage adapter failed a conformance check. */
export type AdapterConformanceKind = 'user' | 'refreshToken';

/**
 * Thrown when an adapter does not satisfy the storage contract. The `adapter`
 * and `check` properties identify the failing operation; `cause` preserves
 * the original assertion or adapter error.
 */
export class AdapterConformanceError extends Error {
  readonly adapter: AdapterConformanceKind;
  readonly check: string;

  constructor(
    adapter: AdapterConformanceKind,
    check: string,
    message: string,
    options?: { cause?: unknown }
  ) {
    super(
      `@cred-kit/adapter-conformance: ${adapter} adapter failed "${check}": ${message}`,
      options
    );
    this.name = 'AdapterConformanceError';
    this.adapter = adapter;
    this.check = check;
  }
}
