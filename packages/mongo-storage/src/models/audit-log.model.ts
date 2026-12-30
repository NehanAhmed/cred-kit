import mongoose, { Connection } from 'mongoose';
import { AUDIT_ACTIONS } from '../types/audit.types.js';
import { AUDIT_LOG_MODEL_NAME, USER_MODEL_NAME } from './model-names.js';
import { resolveCredKitModel } from './model.helper.js';

export const DEFAULT_AUDIT_RETENTION_MS = 90 * 24 * 60 * 60 * 1000;

const createAuditLogSchema = (retentionMs: number) => {
  const schema = new mongoose.Schema(
    {
      user: {
        type: mongoose.Schema.Types.ObjectId,
        ref: USER_MODEL_NAME,
        default: null
      },
      action: {
        type: String,
        required: true,
        enum: AUDIT_ACTIONS
      },
      status: {
        type: String,
        required: true,
        enum: ['success', 'failure']
      },
      ip: {
        type: String,
        maxlength: 64,
        default: null
      },
      userAgent: {
        type: String,
        maxlength: 256,
        default: null
      },
      provider: {
        type: String,
        enum: ['local', 'google', 'github', null],
        default: null
      },
      requestId: {
        type: String,
        maxlength: 128,
        default: null
      },
      metadata: {
        type: mongoose.Schema.Types.Mixed,
        default: null
      }
    },
    { timestamps: true, credKitModel: 'auditLog' }
  );

  schema.index({ user: 1, createdAt: -1 });
  schema.index(
    { createdAt: 1 },
    { expireAfterSeconds: Math.max(0, Math.floor(retentionMs / 1000)) }
  );
  return schema;
};

export function getAuditModel(
  connection: Connection,
  name = AUDIT_LOG_MODEL_NAME,
  collection = 'AuditLog',
  retentionMs = DEFAULT_AUDIT_RETENTION_MS
) {
  return resolveCredKitModel(connection, name, 'auditLog', () =>
    connection.model(name, createAuditLogSchema(retentionMs), collection)
  );
}
