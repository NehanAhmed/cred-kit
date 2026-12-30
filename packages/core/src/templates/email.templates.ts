const escapeHtml = (value: string): string =>
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

export const emailVerification = (verificationLink: string) => {
  return `
        <h1>cred-kit</h1>
        <p>Hi,</p>
        <p>Please click the link below to verify your email address:</p>
        <a href="${verificationLink}">Verify Email</a>
    `;
};

export const passwordReset = (resetLink: string, expiresAt: string) => {
  return `
        <h1>cred-kit</h1>
        <p>Hi,</p>
        <p>Please click the link below to reset your password:</p>
        <a href="${resetLink}">Reset Password</a>
        <p>This link will expire at ${expiresAt}</p>
    `;
};

export const oauthAccountLinked = (provider: string) => {
  return `
        <h1>cred-kit</h1>
        <p>Hi,</p>
        <p>Your ${escapeHtml(provider)} account was just linked to your cred-kit account.</p>
        <p>If you did not make this change, reset your password and contact support immediately.</p>
    `;
};

export const passwordChanged = () => {
  return `
        <h1>cred-kit</h1>
        <p>Hi,</p>
        <p>Your cred-kit password was changed and all other sessions were signed out.</p>
        <p>If you did not make this change, reset your password and contact support immediately.</p>
    `;
};

export const passwordResetCompleted = () => {
  return `
        <h1>cred-kit</h1>
        <p>Hi,</p>
        <p>Your cred-kit password was reset and all other sessions were signed out.</p>
        <p>If you did not make this change, reset your password and contact support immediately.</p>
    `;
};

export const accountDeleted = () => {
  return `
        <h1>cred-kit</h1>
        <p>Hi,</p>
        <p>Your cred-kit account was deleted and all stored sessions were revoked.</p>
        <p>If you did not make this change, contact support immediately.</p>
    `;
};

export const accountExists = () => {
  return `
        <h1>cred-kit</h1>
        <p>Hi,</p>
        <p>An account already exists for this email address. If this was you, sign in instead of registering.</p>
        <p>If you did not request this, you can ignore this message.</p>
    `;
};

export const accountLocked = (details: { lockoutUntil?: Date | null } = {}) => {
  const until = details.lockoutUntil ? ` until ${details.lockoutUntil.toISOString()}` : '';
  return `
        <h1>cred-kit</h1>
        <p>Hi,</p>
        <p>Multiple failed sign-in attempts were detected for your cred-kit account, so it was temporarily locked${escapeHtml(until)}.</p>
        <p>You can still sign in with your correct password or reset your password.</p>
    `;
};

export const sessionRevoked = () => {
  return `
        <h1>cred-kit</h1>
        <p>Hi,</p>
        <p>Your cred-kit sessions were revoked because a previously used refresh token was presented again.</p>
        <p>If this was not you, reset your password immediately.</p>
    `;
};

export const newLogin = (details: { ip?: string | null; userAgent?: string | null } = {}) => {
  const lines = [
    '<h1>cred-kit</h1>',
    '<p>Hi,</p>',
    '<p>A new login to your cred-kit account was detected.</p>'
  ];

  if (details.ip) {
    lines.push(`<p>IP address: ${escapeHtml(details.ip)}</p>`);
  }
  if (details.userAgent) {
    lines.push(`<p>Device: ${escapeHtml(details.userAgent)}</p>`);
  }
  lines.push('<p>If this was not you, change your password and contact support immediately.</p>');

  return lines.join('\n        ');
};
