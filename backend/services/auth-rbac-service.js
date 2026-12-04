import crypto from 'node:crypto';
import { matrixStore } from '../database/matrix-store.js';
import { getOrCreateWallet } from './double-entry-ledger.js';
import { verifyAuthToken } from '../utils/auth-verifier.js';

/**
 * MATRIX AUTHENTICATION, SESSIONS & RBAC SERVICE
 *
 * Roles:
 * - Super Admin
 * - Admin
 * - Moderator
 * - Support Agent
 * - Standard User
 *
 * Security:
 * - Password hashing via Node crypto.scryptSync + 16-byte random salt + timingSafeEqual
 * - HMAC-SHA256 signed Matrix session tokens using process.env.MATRIX_AUTH_SECRET (or ephemeral CSPRNG secret)
 * - Supports Firebase Auth ID tokens AND native Matrix Email/Password + MFA + session revocation
 */

export const ROLES = ['Super Admin', 'Admin', 'Moderator', 'Support Agent', 'Standard User'];

const ADMIN_ROLES = new Set(['Super Admin', 'Admin', 'Moderator', 'Support Agent']);

const EPHEMERAL_SESSION_SECRET = crypto.randomBytes(32).toString('hex');
function getSessionSecret() {
  return process.env.MATRIX_AUTH_SECRET || EPHEMERAL_SESSION_SECRET;
}

function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const derived = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password, storedHash) {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, keyHex] = storedHash.split(':');
  const keyBuf = Buffer.from(keyHex, 'hex');
  const derivedBuf = crypto.scryptSync(String(password), salt, 64);
  if (keyBuf.length !== derivedBuf.length) return false;
  return crypto.timingSafeEqual(keyBuf, derivedBuf);
}

function signSessionToken(payload) {
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', getSessionSecret()).update(encoded).digest('base64url');
  return `mtx.${encoded}.${sig}`;
}

function verifySessionToken(token) {
  if (!token || typeof token !== 'string' || !token.startsWith('mtx.')) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [, encoded, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', getSessionSecret()).update(encoded).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) return null;
  try {
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    if (!payload.sid || !payload.uid || (payload.exp && Date.now() > payload.exp)) return null;
    const session = matrixStore.sessions.get(payload.sid);
    if (!session || session.revoked) return null;
    return { ...payload, session };
  } catch {
    return null;
  }
}

function getAdminEmails() {
  const envList = (process.env.ADMIN_EMAIL_WHITELIST || 'aleemka14@gmail.com')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  return new Set([...envList, 'aleemka14@gmail.com', 'futurebillionairehrx@gmail.com']);
}

export function sanitizeUser(user) {
  if (!user) return null;
  const { passwordHash, mfaSecret, ...safe } = user;
  return {
    ...safe,
    mfaEnabled: Boolean(user.mfaEnabled),
  };
}

export const authRbacService = {
  hashPassword,
  verifyPassword,

  getOrProvisionUser({ uid, email = '', displayName = '' }) {
    let user = matrixStore.users.get(uid);
    const adminEmails = getAdminEmails();
    const isAdminEmail = email && adminEmails.has(email.toLowerCase());
    const now = Date.now();

    if (!user) {
      const role = isAdminEmail || uid === '4m3i5Kbu9MV2x23vRbYImQpGeDn1' ? 'Super Admin' : 'Standard User';
      user = {
        id: uid,
        email: email.toLowerCase(),
        displayName: displayName || (email ? email.split('@')[0] : 'Matrix Trader'),
        role,
        status: 'active', // active | suspended | banned
        tradingRestricted: false,
        emailVerified: Boolean(isAdminEmail),
        mfaEnabled: false,
        createdAt: now,
        updatedAt: now,
        lastLoginAt: now,
      };
      matrixStore.users.set(uid, user);
      matrixStore.persistDoc('users', uid, sanitizeUser(user));
      getOrCreateWallet(uid, 'demo');
      getOrCreateWallet(uid, 'production');
    } else if (isAdminEmail && user.role === 'Standard User') {
      user.role = 'Super Admin';
      user.updatedAt = now;
    }
    return user;
  },

  register({ email, password, displayName = '', ip = '127.0.0.1', userAgent = 'Web' }) {
    const cleanEmail = String(email || '').trim().toLowerCase();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      throw new Error('Please enter a valid email address.');
    }
    if (!password || String(password).length < 8) {
      throw new Error('Password must be at least 8 characters.');
    }

    for (const existing of matrixStore.users.values()) {
      if (existing.email === cleanEmail) {
        throw new Error('An account with this email already exists.');
      }
    }

    const uid = `usr_${crypto.randomBytes(6).toString('hex')}`;
    const adminEmails = getAdminEmails();
    const role = adminEmails.has(cleanEmail) ? 'Super Admin' : 'Standard User';
    const now = Date.now();

    const user = {
      id: uid,
      email: cleanEmail,
      displayName: String(displayName || cleanEmail.split('@')[0]).trim().slice(0, 60),
      passwordHash: hashPassword(password),
      role,
      status: 'active',
      tradingRestricted: false,
      emailVerified: false,
      mfaEnabled: false,
      createdAt: now,
      updatedAt: now,
      lastLoginAt: now,
    };

    matrixStore.users.set(uid, user);
    matrixStore.persistDoc('users', uid, sanitizeUser(user));
    getOrCreateWallet(uid, 'demo');
    getOrCreateWallet(uid, 'production');

    // Generate email verification code
    const verifyCode = String(crypto.randomInt(100000, 999999));
    matrixStore.emailVerifications.set(uid, { code: verifyCode, expiresAt: now + 3600000 });

    const sessionData = this.createSession(user, { ip, userAgent });
    matrixStore.addAuditLog({
      actorId: uid,
      actorRole: role,
      action: 'user_registered',
      module: 'auth',
      targetId: uid,
      ip,
    });
    matrixStore.addNotification(uid, {
      title: 'Welcome to Matrix',
      message: `Verify your email with code ${verifyCode} inside Profile Settings to enable full account security.`,
      type: 'info',
    });

    return {
      user: sanitizeUser(user),
      token: sessionData.token,
      session: sessionData.session,
      verificationRequired: true,
      devVerificationCode: process.env.NODE_ENV !== 'production' ? verifyCode : undefined,
    };
  },

  login({ email, password, mfaCode = '', ip = '127.0.0.1', userAgent = 'Web' }) {
    const cleanEmail = String(email || '').trim().toLowerCase();
    let user = null;
    for (const u of matrixStore.users.values()) {
      if (u.email === cleanEmail) {
        user = u;
        break;
      }
    }
    if (!user || !user.passwordHash || !verifyPassword(password, user.passwordHash)) {
      matrixStore.loginHistory.unshift({
        id: matrixStore.newId('lgn'),
        email: cleanEmail,
        success: false,
        reason: 'Invalid credentials',
        ip,
        userAgent,
        timestamp: Date.now(),
      });
      throw new Error('Invalid email or password.');
    }

    if (user.status === 'banned') {
      throw new Error('This account has been permanently suspended.');
    }

    if (user.mfaEnabled) {
      if (!mfaCode || String(mfaCode).trim() !== String(user.mfaDemoPin || '654321')) {
        return { mfaRequired: true, userId: user.id };
      }
    }

    user.lastLoginAt = Date.now();
    user.updatedAt = Date.now();
    const sessionData = this.createSession(user, { ip, userAgent });

    matrixStore.loginHistory.unshift({
      id: matrixStore.newId('lgn'),
      userId: user.id,
      email: cleanEmail,
      success: true,
      ip,
      userAgent,
      timestamp: Date.now(),
    });
    if (matrixStore.loginHistory.length > 500) matrixStore.loginHistory.length = 500;

    return {
      mfaRequired: false,
      user: sanitizeUser(user),
      token: sessionData.token,
      session: sessionData.session,
    };
  },

  createSession(user, { ip = '127.0.0.1', userAgent = 'Web' } = {}) {
    const sid = `ses_${crypto.randomBytes(8).toString('hex')}`;
    const now = Date.now();
    const exp = now + 7 * 86400000;
    const session = {
      id: sid,
      userId: user.id,
      role: user.role,
      ip,
      userAgent: String(userAgent).slice(0, 140),
      createdAt: now,
      lastSeenAt: now,
      expiresAt: exp,
      revoked: false,
    };
    matrixStore.sessions.set(sid, session);
    matrixStore.persistDoc('user_sessions', sid, session);
    const token = signSessionToken({ sid, uid: user.id, role: user.role, exp });
    return { token, session };
  },

  async verifySupabaseToken(token) {
    const supabaseUrl = (process.env.VITE_SUPABASE_URL || '').trim().replace(/\/$/, '');
    const supabaseKey = (
      process.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
      process.env.VITE_SUPABASE_ANON_KEY ||
      ''
    ).trim();
    if (!supabaseUrl || !supabaseKey || !token || token.split('.').length !== 3) {
      return null;
    }
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 5000);
    try {
      const response = await fetch(`${supabaseUrl}/auth/v1/user`, {
        method: 'GET',
        headers: {
          apikey: supabaseKey,
          Authorization: `Bearer ${token}`,
        },
        signal: controller.signal,
      });
      if (!response.ok) {
        return null;
      }
      const supaUser = await response.json().catch(() => null);
      if (!supaUser || !supaUser.id) {
        return null;
      }
      const meta = supaUser.user_metadata || {};
      const displayName = String(
        meta.full_name || meta.name || meta.display_name || (supaUser.email ? supaUser.email.split('@')[0] : 'Matrix Trader')
      ).trim();
      return {
        authenticated: true,
        uid: supaUser.id,
        email: supaUser.email || '',
        displayName,
        emailVerified: Boolean(supaUser.email_confirmed_at || supaUser.confirmed_at),
      };
    } catch {
      return null;
    } finally {
      clearTimeout(timeoutId);
    }
  },

  async authenticateBearerToken(token) {
    if (!token || typeof token !== 'string') {
      return { authenticated: false, error: 'Missing Authorization Bearer token.', errorCode: 'UNAUTHORIZED' };
    }

    // 1. Check Matrix HMAC session token
    if (token.startsWith('mtx.')) {
      const verified = verifySessionToken(token);
      if (!verified) {
        return { authenticated: false, error: 'Matrix session expired or revoked.', errorCode: 'INVALID_SESSION' };
      }
      const user = matrixStore.users.get(verified.uid);
      if (!user) {
        return { authenticated: false, error: 'User account no longer exists.', errorCode: 'USER_NOT_FOUND' };
      }
      if (user.status === 'banned') {
        return { authenticated: false, error: 'This account has been suspended.', errorCode: 'ACCOUNT_BANNED' };
      }
      verified.session.lastSeenAt = Date.now();
      return {
        authenticated: true,
        uid: user.id,
        email: user.email,
        role: user.role,
        sessionId: verified.sid,
        user: sanitizeUser(user),
      };
    }

    // 2. Check Supabase Auth JWT via Supabase /auth/v1/user
    const supaAuth = await this.verifySupabaseToken(token);
    if (supaAuth?.authenticated) {
      const user = this.getOrProvisionUser({
        uid: supaAuth.uid,
        email: supaAuth.email,
        displayName: supaAuth.displayName,
      });
      if (user.status === 'banned') {
        return { authenticated: false, error: 'This account has been suspended.', errorCode: 'ACCOUNT_BANNED' };
      }
      if (supaAuth.emailVerified && !user.emailVerified) {
        user.emailVerified = true;
      }
      return {
        authenticated: true,
        uid: user.id,
        email: user.email,
        role: user.role,
        user: sanitizeUser(user),
      };
    }

    return null;
  },

  async authenticateRequest(req) {
    const authHeader = req.headers?.authorization || req.headers?.Authorization || '';
    const token = typeof authHeader === 'string' && authHeader.toLowerCase().startsWith('bearer ')
      ? authHeader.substring(7).trim()
      : null;

    if (!token) {
      return { authenticated: false, error: 'Missing Authorization Bearer token.', errorCode: 'UNAUTHORIZED' };
    }

    const tokenRes = await this.authenticateBearerToken(token);
    if (tokenRes) {
      return tokenRes;
    }

    // 3. Fallback: Check Firebase ID token
    const fbAuth = await verifyAuthToken(req);
    if (!fbAuth.authenticated) {
      return fbAuth;
    }

    const user = this.getOrProvisionUser({
      uid: fbAuth.uid,
      email: fbAuth.email,
      displayName: fbAuth.email ? fbAuth.email.split('@')[0] : 'Matrix User',
    });

    if (user.status === 'banned') {
      return { authenticated: false, error: 'This account has been suspended.', errorCode: 'ACCOUNT_BANNED' };
    }

    return {
      authenticated: true,
      uid: user.id,
      email: user.email,
      role: user.role,
      user: sanitizeUser(user),
    };
  },

  async authorizeAdmin(req, minRoles = ['Super Admin', 'Admin', 'Moderator', 'Support Agent']) {
    const passkeyHeader = req.headers?.['x-admin-passkey'] || req.headers?.['X-Admin-Passkey'];
    const expectedPasskey = process.env.ADMIN_PASSKEY || '';
    if (expectedPasskey && passkeyHeader === expectedPasskey) {
      return { authorized: true, uid: 'admin_passkey', role: 'Super Admin', method: 'passkey' };
    }

    const authRes = await this.authenticateRequest(req);
    if (!authRes.authenticated) {
      return { authorized: false, error: authRes.error, errorCode: authRes.errorCode };
    }
    if (!minRoles.includes(authRes.role) && !ADMIN_ROLES.has(authRes.role)) {
      return {
        authorized: false,
        error: `Forbidden: Requires role [${minRoles.join(', ')}].`,
        errorCode: 'FORBIDDEN',
      };
    }
    if (!minRoles.includes(authRes.role)) {
      return {
        authorized: false,
        error: `Forbidden: Role '${authRes.role}' cannot perform this action.`,
        errorCode: 'INSUFFICIENT_ROLE',
      };
    }
    return { authorized: true, uid: authRes.uid, email: authRes.email, role: authRes.role, user: authRes.user };
  },

  verifyEmailCode(userId, code) {
    const user = matrixStore.users.get(userId);
    if (!user) throw new Error('User not found.');
    const pending = matrixStore.emailVerifications.get(userId);
    if (!pending || Date.now() > pending.expiresAt) {
      throw new Error('Verification code expired. Request a new code.');
    }
    if (String(code).trim() !== pending.code) {
      throw new Error('Invalid verification code.');
    }
    user.emailVerified = true;
    user.updatedAt = Date.now();
    matrixStore.emailVerifications.delete(userId);
    matrixStore.persistDoc('users', userId, sanitizeUser(user));
    return sanitizeUser(user);
  },

  requestPasswordReset(email) {
    const cleanEmail = String(email || '').trim().toLowerCase();
    for (const user of matrixStore.users.values()) {
      if (user.email === cleanEmail) {
        const resetToken = crypto.randomBytes(4).toString('hex').toUpperCase();
        matrixStore.passwordResets.set(cleanEmail, { token: resetToken, userId: user.id, expiresAt: Date.now() + 900000 });
        return { sent: true, devResetToken: process.env.NODE_ENV !== 'production' ? resetToken : undefined };
      }
    }
    return { sent: true };
  },

  confirmPasswordReset({ email, token, newPassword }) {
    const cleanEmail = String(email || '').trim().toLowerCase();
    if (!newPassword || String(newPassword).length < 8) {
      throw new Error('New password must be at least 8 characters.');
    }
    const rec = matrixStore.passwordResets.get(cleanEmail);
    if (!rec || Date.now() > rec.expiresAt || rec.token !== String(token || '').trim().toUpperCase()) {
      throw new Error('Invalid or expired password reset token.');
    }
    const user = matrixStore.users.get(rec.userId);
    if (!user) throw new Error('User not found.');
    user.passwordHash = hashPassword(newPassword);
    user.updatedAt = Date.now();
    matrixStore.passwordResets.delete(cleanEmail);
    return { reset: true };
  },

  toggleMfa(userId, enabled, pin = '654321') {
    const user = matrixStore.users.get(userId);
    if (!user) throw new Error('User not found.');
    user.mfaEnabled = Boolean(enabled);
    if (enabled) user.mfaDemoPin = String(pin || '654321');
    user.updatedAt = Date.now();
    matrixStore.persistDoc('users', userId, sanitizeUser(user));
    return sanitizeUser(user);
  },

  revokeSession(userId, sessionId) {
    const session = matrixStore.sessions.get(sessionId);
    if (!session || session.userId !== userId) throw new Error('Session not found.');
    session.revoked = true;
    matrixStore.persistDoc('user_sessions', sessionId, session);
    return true;
  },

  getUserSessions(userId) {
    return Array.from(matrixStore.sessions.values())
      .filter((s) => s.userId === userId && !s.revoked)
      .sort((a, b) => b.lastSeenAt - a.lastSeenAt);
  },
};
