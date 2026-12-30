import mongoose, { Connection } from 'mongoose';
import { USER_MODEL_NAME } from './model-names.js';
import { resolveCredKitModel } from './model.helper.js';

const userSchema = new mongoose.Schema(
  {
    username: {
      type: String,
      required: true,
      minlength: 3,
      maxlength: 30,
      match: /^[a-z0-9_.-]{3,30}$/
    },
    email: {
      type: String,
      required: true,
      unique: true
    },
    password: {
      type: String,
      required: false,
      select: false
    },
    bio: {
      type: String,
      required: false
    },
    phoneNumber: {
      type: String,
      required: false
    },
    gender: {
      type: String,
      enum: ['male', 'female', 'other', null],
      default: null
    },
    isVerified: {
      type: Boolean,
      default: false
    },
    tokenVersion: {
      type: Number,
      default: 0,
      min: 0
    },
    verificationSentAt: {
      type: Date,
      default: null
    },
    verificationSendCount: {
      type: Number,
      default: 0,
      min: 0
    },
    verificationSendWindowAt: {
      type: Date,
      default: null
    },
    unverifiedExpiresAt: {
      type: Date,
      default: null
    },
    verificationToken: {
      type: String,
      default: null,
      select: false
    },
    verificationTokenExpires: {
      type: Date,
      default: null
    },
    verificationTokenLookup: {
      type: String,
      default: null,
      select: false
    },
    resetPasswordToken: {
      type: String,
      default: null,
      select: false
    },
    resetPasswordExpires: {
      type: Date,
      default: null
    },
    resetPasswordTokenLookup: {
      type: String,
      default: null,
      select: false
    },
    resetPasswordSentAt: {
      type: Date,
      default: null
    },
    resetPasswordSendCount: {
      type: Number,
      default: 0,
      min: 0
    },
    resetPasswordSendWindowAt: {
      type: Date,
      default: null
    },
    googleId: {
      type: String
    },
    githubId: {
      type: String
    },
    provider: {
      type: String,
      enum: ['local', 'github', 'google'],
      default: 'local'
    },
    avatar: {
      type: String,
      default: null
    },
    loginAttempts: {
      type: Number,
      default: 0
    },
    lockoutUntil: {
      type: Date,
      default: null
    },
    lastLogin: {
      type: Date,
      default: null
    },
    lastIp: {
      type: String,
      default: null
    }
  },
  { timestamps: true, credKitModel: 'user' }
);

userSchema.index({ username: 1 }, { unique: true, collation: { locale: 'en', strength: 2 } });
userSchema.index({ verificationToken: 1, verificationTokenExpires: 1 });
userSchema.index({ resetPasswordToken: 1, resetPasswordExpires: 1 });
userSchema.index(
  { verificationTokenLookup: 1 },
  {
    unique: true,
    partialFilterExpression: { verificationTokenLookup: { $type: 'string' } }
  }
);
userSchema.index(
  { resetPasswordTokenLookup: 1 },
  {
    unique: true,
    partialFilterExpression: { resetPasswordTokenLookup: { $type: 'string' } }
  }
);
userSchema.index({ googleId: 1 }, { unique: true, sparse: true });
userSchema.index({ githubId: 1 }, { unique: true, sparse: true });
userSchema.index(
  { unverifiedExpiresAt: 1 },
  {
    expireAfterSeconds: 0,
    partialFilterExpression: { isVerified: false }
  }
);

const validateLocalPassword = function (this: {
  provider?: string;
  password?: string | null;
  getUpdate?: () => unknown;
}) {
  if (this.provider === 'local' && !this.password) {
    throw new Error('Password is required for local accounts');
  }
};

userSchema.pre('save', validateLocalPassword);

// `pre('save')` does not run for findOneAndUpdate/updateOne. Re-check the
// invariant on update paths that touch the password/provider fields, in
// addition to `runValidators: true` on the adapter calls.
userSchema.pre(['findOneAndUpdate', 'updateOne', 'updateMany'], function () {
  const update = this.getUpdate() as Record<string, unknown> | null | undefined;
  if (!update) return;
  const set = (update.$set ?? update) as Record<string, unknown>;
  if (Object.prototype.hasOwnProperty.call(set, 'password')) {
    const password = set.password;
    if (typeof password !== 'string' || password.length === 0) {
      throw new Error('Password is required for local accounts');
    }
  }
});

export function getUserModel(connection: Connection, name = USER_MODEL_NAME, collection = 'User') {
  return resolveCredKitModel(connection, name, 'user', () =>
    connection.model(name, userSchema, collection)
  );
}
