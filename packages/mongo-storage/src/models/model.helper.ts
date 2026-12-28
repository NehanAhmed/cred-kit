import type { Connection, Model } from 'mongoose';

/**
 * Internal marker stored in the schema options so a model previously created
 * by cred-kit can be distinguished from a host model that happens to share the
 * same connection/name. Returning a host model here would silently bind the
 * adapter to an incompatible schema.
 */
export type CredKitModelKind = 'user' | 'refreshToken' | 'auditLog';

export const resolveCredKitModel = (
  connection: Connection,
  name: string,
  kind: CredKitModelKind,
  create: () => unknown
): Model<any> => {
  const existing = connection.models[name] as Model<any> | undefined;
  if (existing) {
    const marker = (existing.schema.options as Record<string, unknown>).credKitModel;
    if (marker !== kind) {
      throw new Error(
        `cred-kit: model "${name}" already exists on this connection with an incompatible schema; ` +
          `use a different connection or model name instead of reusing a host model`
      );
    }
    return existing;
  }
  return create() as Model<any>;
};
