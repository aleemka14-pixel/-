import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Globe2,
  KeyRound,
  Lock,
  LogOut,
  Shield,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import type { ComplianceProfile, MatrixUser } from '../../types/matrix';
import { matrixApi, setMatrixSessionToken } from '../../lib/matrix-api';
import { isSupabaseConfigured, supabaseClient } from '../../lib/supabase';
import { matrixDataService } from '../../services/matrix-data-service';
import { MatrixLogoMark } from './market-visuals';

interface AuthProfileViewProps {
  currentUser: MatrixUser | null;
  compliance: ComplianceProfile | null;
  onAuthUpdated: () => Promise<void>;
  onNotify: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

export function AuthProfileView({
  currentUser,
  compliance,
  onAuthUpdated,
  onNotify,
}: AuthProfileViewProps) {
  const [authTab, setAuthTab] = useState<'login' | 'register' | 'reset'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [mfaCode, setMfaCode] = useState('');
  const [mfaRequired, setMfaRequired] = useState(false);
  const [resetToken, setResetToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  // Profile / Compliance state
  const [verifyCode, setVerifyCode] = useState('');
  const [sessions, setSessions] = useState<any[]>([]);
  const [loginHistory, setLoginHistory] = useState<any[]>([]);
  const [jurisdictions, setJurisdictions] = useState<any[]>([]);
  const [kycFullName, setKycFullName] = useState('');
  const [kycCountry, setKycCountry] = useState(compliance?.countryCode || 'US');
  const [kycDob, setKycDob] = useState('');
  const [kycDocType, setKycDocType] = useState('passport');
  const [kycDocLast4, setKycDocLast4] = useState('');

  const [dailyDepositLimit, setDailyDepositLimit] = useState(String(compliance?.dailyDepositLimitUsd || 5000));
  const [dailyLossLimit, setDailyLossLimit] = useState(String(compliance?.dailyLossLimitUsd || 2500));
  const [maxOrderExposure, setMaxOrderExposure] = useState(String(compliance?.maxOrderExposureUsd || 10000));

  useEffect(() => {
    if (currentUser) {
      matrixApi.getSessions().then((res) => {
        setSessions(res.sessions || []);
        setLoginHistory(res.loginHistory || []);
      }).catch(() => {});
      matrixApi.getCompliance().then((res) => {
        setJurisdictions(res.jurisdictions || []);
        if (res.profile) {
          setKycCountry(res.profile.countryCode);
          setDailyDepositLimit(String(res.profile.dailyDepositLimitUsd));
          setDailyLossLimit(String(res.profile.dailyLossLimitUsd));
          setMaxOrderExposure(String(res.profile.maxOrderExposureUsd));
        }
      }).catch(() => {});
    }
  }, [currentUser?.id]);

  const handleGoogleAuth = async (mode: 'login' | 'register') => {
    setAuthError(null);
    if (!isSupabaseConfigured()) {
      const msg = 'Supabase environment variables are not configured.';
      setAuthError(msg);
      onNotify(msg, 'error');
      return;
    }
    setGoogleBusy(true);
    try {
      await supabaseClient.signInWithGoogle();
      // Browser redirects to Google OAuth consent flow when Google provider is enabled
    } catch (err: any) {
      const raw = err?.message || '';
      const friendly =
        /not enabled|unsupported provider/i.test(raw)
          ? `Google ${mode === 'register' ? 'Sign-Up' : 'Login'} requires enabling the Google provider in your Supabase Dashboard (Authentication → Providers → Google).`
          : raw || 'Unable to start Google authentication.';
      setAuthError(friendly);
      onNotify(friendly, 'error');
      setGoogleBusy(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setBusy(true);
    try {
      if (isSupabaseConfigured()) {
        try {
          const supaSession = await supabaseClient.signInWithEmail(email, password);
          await matrixDataService.syncSupabaseProfile(supaSession);
          setMatrixSessionToken(null);
          await onAuthUpdated();
          onNotify('Signed in to Matrix.', 'success');
          return;
        } catch (supaErr: any) {
          const msg = String(supaErr?.message || '');
          if (/email not confirmed/i.test(msg)) {
            throw new Error('Please confirm your email address from the link sent to your inbox before signing in.');
          }
          // Fall back to Matrix native/demo credential engine if account was created locally
        }
      }

      const res = await matrixApi.login({ email, password, mfaCode: mfaRequired ? mfaCode : undefined });
      if (res.mfaRequired) {
        setMfaRequired(true);
        onNotify('Enter your 6-digit MFA code to finish signing in.', 'info');
      } else if (res.token) {
        setMatrixSessionToken(res.token);
        await onAuthUpdated();
        onNotify('Signed in to Matrix.', 'success');
      }
    } catch (err: any) {
      const msg = err.message || 'Sign in failed';
      setAuthError(msg);
      onNotify(msg, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setBusy(true);
    try {
      if (isSupabaseConfigured()) {
        const supaRes = await supabaseClient.signUpWithEmail(email, password, displayName);
        if (supaRes.requiresEmailConfirmation) {
          onNotify('Account created! Please confirm your email from your inbox, then sign in.', 'info');
          setAuthTab('login');
          return;
        }
        if (supaRes.session) {
          await matrixDataService.syncSupabaseProfile(supaRes.session);
          setMatrixSessionToken(null);
          await onAuthUpdated();
          onNotify('Account created and signed in to Matrix.', 'success');
          return;
        }
      }

      const res = await matrixApi.register({ email, password, displayName });
      if (res.token) {
        setMatrixSessionToken(res.token);
        await onAuthUpdated();
        onNotify(
          res.devVerificationCode
            ? `Account created. Verification code: ${res.devVerificationCode}`
            : 'Account created! Check notifications for your verification code.',
          'success'
        );
      }
    } catch (err: any) {
      const msg = err.message || 'Registration failed';
      setAuthError(msg);
      onNotify(msg, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleDemoWalletConnect = async () => {
    setAuthError(null);
    setBusy(true);
    try {
      const demoEmail = `trader_${Math.floor(1000 + Math.random() * 9000)}@matrix.demo`;
      const demoPass = 'MatrixDemo2026!';
      const res = await matrixApi.register({
        email: demoEmail,
        password: demoPass,
        displayName: `Trader ${demoEmail.slice(7, 11)}`,
      });
      if (res.token) {
        setMatrixSessionToken(res.token);
        await onAuthUpdated();
        onNotify('Connected with $2,500.00 Sandbox Margin.', 'success');
      }
    } catch (err: any) {
      onNotify(err.message || 'Demo account connection failed', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleSignOut = async () => {
    try {
      await matrixDataService.signOutAll();
      await onAuthUpdated();
      onNotify('Signed out securely.', 'info');
    } catch {
      // ignore
    }
  };

  const isInIframe = typeof window !== 'undefined' && window.self !== window.top;

  if (!currentUser) {
    return (
      <div className="max-w-lg mx-auto py-8">
        <div className="matrix-surface-elevated matrix-micro-grid relative overflow-hidden rounded-2xl p-6 sm:p-8 space-y-6">
          <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-[#39FF79]/60 to-transparent" />
          <div className="space-y-2">
            <MatrixLogoMark height={36} framed />
            <div className="text-[10px] font-mono tracking-wider text-[#39FF79]">MATRIX IDENTITY</div>
            <h1 className="font-display text-2xl font-bold text-white mt-1">
              {authTab === 'login' ? 'Sign in to Matrix' : authTab === 'register' ? 'Create Matrix Account' : 'Reset Password'}
            </h1>
            <p className="text-xs text-[#A6B3AA] mt-1">
              Access your portfolio, server-side clearing ledger, and compliance profile.
            </p>
          </div>

          <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[#050C08] border border-[rgba(80,255,130,0.16)]">
            {(['login', 'register', 'reset'] as const).map((t) => (
              <button
                key={t}
                onClick={() => {
                  setAuthTab(t);
                  setAuthError(null);
                }}
                className={`py-2 text-xs font-medium rounded-lg capitalize cursor-pointer transition-colors ${
                  authTab === t ? 'bg-[#174D2C] text-[#39FF79]' : 'text-[#A6B3AA] hover:text-white'
                }`}
              >
                {t === 'reset' ? 'Reset' : t}
              </button>
            ))}
          </div>

          {authError && (
            <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200 leading-relaxed">
              {authError}
            </div>
          )}

          {(authTab === 'login' || authTab === 'register') && (
            <div className="space-y-3">
              <button
                type="button"
                disabled={busy || googleBusy}
                onClick={() => handleGoogleAuth(authTab)}
                className="w-full h-11 px-4 rounded-xl border border-[rgba(80,255,130,0.28)] bg-[#0c1811] hover:bg-[#13261b] hover:border-[#39FF79]/60 text-xs font-semibold text-[#f0f8f2] flex items-center justify-center gap-2.5 transition-all cursor-pointer disabled:opacity-60"
              >
                <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true" className="shrink-0">
                  <path
                    fill="#EA4335"
                    d="M12 10.2v3.9h5.4c-.2 1.3-1.5 3.9-5.4 3.9-3.3 0-6-2.7-6-6s2.7-6 6-6c1.9 0 3.1.8 3.8 1.5l2.6-2.5C16.8 3.5 14.6 2.5 12 2.5 6.8 2.5 2.5 6.8 2.5 12s4.3 9.5 9.5 9.5c5.5 0 9.1-3.8 9.1-9.2 0-.6-.1-1.1-.2-1.6H12z"
                  />
                  <path
                    fill="#34A853"
                    d="M3.7 7.6l3.2 2.3C7.8 8 9.7 6.6 12 6.6c1.9 0 3.1.8 3.8 1.5l2.6-2.5C16.8 3.5 14.6 2.5 12 2.5 8.3 2.5 5.1 4.6 3.7 7.6z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M12 21.5c2.6 0 4.8-.9 6.4-2.3l-3-2.4c-.8.6-1.9 1-3.4 1-2.6 0-4.8-1.8-5.6-4.2l-3.2 2.5c1.5 3.2 4.9 5.4 8.8 5.4z"
                  />
                  <path
                    fill="#4285F4"
                    d="M21.1 12.3c0-.6-.1-1.1-.2-1.6H12v3.9h5.4c-.3 1.4-1.1 2.4-2 3.1l3 2.4c1.8-1.6 2.7-4.1 2.7-7.8z"
                  />
                </svg>
                <span>
                  {googleBusy
                    ? 'Redirecting to Google...'
                    : authTab === 'login'
                    ? 'Sign in with Google'
                    : 'Sign up with Google'}
                </span>
              </button>
              {isInIframe && (
                <p className="text-[11px] text-center text-[#8fa495]">
                  Note: Google login must be opened in a full browser tab (iframes block Google sign-in).
                </p>
              )}
              <div className="relative flex items-center py-1">
                <div className="flex-grow border-t border-[rgba(80,255,130,0.12)]" />
                <span className="px-3 text-[10px] font-mono uppercase tracking-wider text-[#7c9082]">
                  or continue with email
                </span>
                <div className="flex-grow border-t border-[rgba(80,255,130,0.12)]" />
              </div>
            </div>
          )}

          {authTab === 'login' && (
            <form onSubmit={handleLogin} className="space-y-4">
              <label className="block space-y-1.5">
                <span className="text-xs text-[#A6B3AA]">Email Address</span>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="matrix-input w-full h-10 px-3 rounded-xl text-sm"
                  placeholder="trader@domain.com"
                />
              </label>
              <label className="block space-y-1.5">
                <span className="text-xs text-[#A6B3AA]">Password</span>
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="matrix-input w-full h-10 px-3 rounded-xl text-sm"
                  placeholder="••••••••"
                />
              </label>
              {mfaRequired && (
                <label className="block space-y-1.5">
                  <span className="text-xs text-[#39FF79]">MFA Code (Default test pin: 654321)</span>
                  <input
                    type="text"
                    required
                    value={mfaCode}
                    onChange={(e) => setMfaCode(e.target.value)}
                    className="matrix-input w-full h-10 px-3 rounded-xl text-sm font-mono border-[#39FF79]/60"
                    placeholder="654321"
                  />
                </label>
              )}
              <button disabled={busy || googleBusy} className="matrix-btn-primary w-full py-3 rounded-xl text-xs cursor-pointer">
                {busy ? 'Authenticating...' : 'Sign In'}
              </button>
            </form>
          )}

          {authTab === 'register' && (
            <form onSubmit={handleRegister} className="space-y-4">
              <label className="block space-y-1.5">
                <span className="text-xs text-[#A6B3AA]">Display Name</span>
                <input
                  type="text"
                  required
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className="matrix-input w-full h-10 px-3 rounded-xl text-sm"
                  placeholder="Alex Mercer"
                />
              </label>
              <label className="block space-y-1.5">
                <span className="text-xs text-[#A6B3AA]">Email Address</span>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="matrix-input w-full h-10 px-3 rounded-xl text-sm"
                  placeholder="trader@domain.com"
                />
              </label>
              <label className="block space-y-1.5">
                <span className="text-xs text-[#A6B3AA]">Password (min 8 chars)</span>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="matrix-input w-full h-10 px-3 rounded-xl text-sm"
                  placeholder="Minimum 8 characters"
                />
              </label>
              <button disabled={busy || googleBusy} className="matrix-btn-primary w-full py-3 rounded-xl text-xs cursor-pointer">
                {busy ? 'Creating Account...' : 'Create Matrix Account'}
              </button>
            </form>
          )}

          {authTab === 'reset' && (
            <div className="space-y-4">
              <label className="block space-y-1.5">
                <span className="text-xs text-[#A6B3AA]">Account Email</span>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="trader@domain.com"
                  className="matrix-input w-full h-10 px-3 rounded-xl text-sm"
                />
              </label>
              {isSupabaseConfigured() && (
                <button
                  type="button"
                  onClick={async () => {
                    setAuthError(null);
                    try {
                      await supabaseClient.resetPasswordForEmail(email);
                      onNotify('Password reset email sent via Supabase if that account exists.', 'info');
                    } catch (err: any) {
                      setAuthError(err.message);
                      onNotify(err.message, 'error');
                    }
                  }}
                  className="matrix-btn-primary w-full py-2.5 rounded-xl text-xs cursor-pointer"
                >
                  Send Password Reset Link
                </button>
              )}
              <button
                type="button"
                onClick={async () => {
                  try {
                    const r = await matrixApi.requestPasswordReset(email);
                    onNotify(r.devResetToken ? `Reset token: ${r.devResetToken}` : 'Reset instructions dispatched if account exists.', 'info');
                  } catch (err: any) {
                    onNotify(err.message, 'error');
                  }
                }}
                className="matrix-btn-secondary w-full py-2.5 rounded-xl text-xs cursor-pointer"
              >
                Request Local Matrix Reset Token
              </button>
              <div className="grid grid-cols-2 gap-2 pt-2">
                <input
                  placeholder="Reset Token"
                  value={resetToken}
                  onChange={(e) => setResetToken(e.target.value)}
                  className="matrix-input h-10 px-3 rounded-xl text-xs font-mono"
                />
                <input
                  type="password"
                  placeholder="New Password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="matrix-input h-10 px-3 rounded-xl text-xs"
                />
              </div>
              <button
                type="button"
                onClick={async () => {
                  try {
                    await matrixApi.confirmPasswordReset({ email, token: resetToken, newPassword });
                    onNotify('Password updated. You can now sign in.', 'success');
                    setAuthTab('login');
                  } catch (err: any) {
                    onNotify(err.message, 'error');
                  }
                }}
                className="matrix-btn-secondary w-full py-2.5 rounded-xl text-xs cursor-pointer"
              >
                Confirm Token Reset
              </button>
            </div>
          )}

          <div className="pt-4 border-t border-[rgba(80,255,130,0.15)] space-y-2">
            <button
              type="button"
              disabled={busy || googleBusy}
              onClick={handleDemoWalletConnect}
              className="matrix-btn-secondary w-full py-2.5 px-4 rounded-xl text-xs text-[#39FF79] flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap"
            >
              <Globe2 size={15} className="text-[#39FF79]" /> Instant Sandbox Trader ($2,500 Demo)
            </button>
            <p className="text-[11px] text-center text-[#A6B3AA]">
              {isSupabaseConfigured()
                ? 'Supabase Auth & Matrix Ledger active'
                : 'Running on Matrix Demo Engine (configure Supabase env keys for persistent DB)'}
            </p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="text-[10px] font-mono tracking-wider text-[#39FF79]">ACCOUNT &amp; COMPLIANCE</div>
          <h1 className="font-display text-2xl font-bold text-white mt-1">
            {currentUser.displayName}
          </h1>
          <div className="text-xs text-[#A6B3AA] mt-1 flex flex-wrap items-center gap-2">
            <span>{currentUser.email}</span>
            <span aria-hidden="true">·</span>
            <span className="text-[#39FF79]">{currentUser.role}</span>
            <span aria-hidden="true">·</span>
            <span>{currentUser.emailVerified ? 'Email Verified' : 'Email Unverified'}</span>
          </div>
        </div>
        <button
          onClick={handleSignOut}
          className="px-4 py-2 rounded-xl border border-[rgba(80,255,130,0.2)] bg-[#07110B] hover:border-rose-400/60 text-xs font-medium text-white inline-flex items-center gap-2 cursor-pointer transition-colors"
        >
          <LogOut size={14} /> Sign Out
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Security, Email Verification & MFA */}
        <div className="matrix-surface rounded-2xl p-6 space-y-5">
          <h2 className="text-sm font-semibold text-white flex items-center gap-2">
            <KeyRound size={15} className="text-[#39FF79]" /> Security &amp; Multi-Factor Auth
          </h2>

          {!currentUser.emailVerified && (
            <div className="p-4 rounded-xl bg-[#050C08] border border-[rgba(80,255,130,0.16)] space-y-2.5">
              <div className="text-xs font-medium text-white">Verify Email Address</div>
              <div className="flex gap-2">
                <input
                  value={verifyCode}
                  onChange={(e) => setVerifyCode(e.target.value)}
                  placeholder="6-digit code"
                  className="matrix-input flex-1 h-9 px-3 rounded-lg text-xs font-mono"
                />
                <button
                  onClick={async () => {
                    try {
                      await matrixApi.verifyEmail(verifyCode);
                      await onAuthUpdated();
                      onNotify('Email verified!', 'success');
                    } catch (err: any) {
                      onNotify(err.message, 'error');
                    }
                  }}
                  className="matrix-btn-primary px-4 rounded-lg text-xs cursor-pointer"
                >
                  Verify
                </button>
              </div>
            </div>
          )}

          <div className="flex items-center justify-between p-4 rounded-xl bg-[#050C08] border border-[rgba(80,255,130,0.14)]">
            <div>
              <div className="text-xs font-semibold text-white">Two-Factor Authentication (MFA)</div>
              <div className="text-[11px] text-[#8EA697] mt-0.5">
                {currentUser.mfaEnabled ? 'Enabled (PIN challenge active on sign-in)' : 'Disabled — enable for extra protection'}
              </div>
            </div>
            <button
              onClick={async () => {
                try {
                  await matrixApi.toggleMfa(!currentUser.mfaEnabled, '654321');
                  await onAuthUpdated();
                  onNotify(`MFA ${!currentUser.mfaEnabled ? 'enabled' : 'disabled'}.`, 'success');
                } catch (err: any) {
                  onNotify(err.message, 'error');
                }
              }}
              className="matrix-btn-secondary px-3.5 py-2 rounded-lg text-xs text-[#8BFFAA] cursor-pointer"
            >
              {currentUser.mfaEnabled ? 'Disable MFA' : 'Enable MFA'}
            </button>
          </div>

          <div className="space-y-2">
            <div className="text-[11px] font-mono text-[#8EA697]">ACTIVE SESSIONS ({sessions.length})</div>
            {sessions.slice(0, 4).map((s) => (
              <div key={s.id} className="p-3 rounded-xl bg-[#050C08] border border-[rgba(80,255,130,0.12)] flex justify-between text-xs">
                <div>
                  <div className="text-[#E2EDE6] truncate max-w-[220px]">{s.userAgent}</div>
                  <div className="text-[10px] font-mono text-[#7A9483]">IP {s.ip} · Active {new Date(s.lastSeenAt).toLocaleTimeString()}</div>
                </div>
                <span className="text-[11px] font-mono text-[#39FF79]">Active</span>
              </div>
            ))}
          </div>
        </div>

        {/* KYC & Responsible Trading */}
        <div className="matrix-surface rounded-2xl p-6 space-y-5">
          <h2 className="text-sm font-semibold text-white flex items-center gap-2">
            <UserCheck size={15} className="text-[#39FF79]" /> Compliance, KYC &amp; Responsible Trading
          </h2>

          <div className="grid grid-cols-2 gap-3 text-xs">
            <div className="p-3 rounded-xl bg-[#050C08] border border-[rgba(80,255,130,0.14)]">
              <div className="text-[10px] font-mono text-[#8EA697]">KYC STATUS</div>
              <div className="font-semibold text-[#8BFFAA] capitalize mt-1">
                {compliance?.kycStatus || 'unverified'}
              </div>
            </div>
            <div className="p-3 rounded-xl bg-[#050C08] border border-[rgba(80,255,130,0.14)]">
              <div className="text-[10px] font-mono text-[#8EA697]">RISK TIER</div>
              <div className="font-semibold text-white capitalize mt-1">
                {compliance?.riskTier || 'low'}
              </div>
            </div>
          </div>

          <form
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                const r = await matrixApi.submitKyc({
                  fullName: kycFullName,
                  countryCode: kycCountry,
                  dateOfBirth: kycDob,
                  documentType: kycDocType,
                  documentLast4: kycDocLast4,
                });
                await onAuthUpdated();
                onNotify(r.message || 'KYC submitted', 'success');
              } catch (err: any) {
                onNotify(err.message, 'error');
              }
            }}
            className="space-y-3 pt-2 border-t border-[rgba(80,255,130,0.12)]"
          >
            <div className="text-xs font-medium text-[#E2EDE6]">Identity Verification (KYC Adapter)</div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <input
                required
                placeholder="Legal Full Name"
                value={kycFullName}
                onChange={(e) => setKycFullName(e.target.value)}
                className="matrix-input h-9 px-3 rounded-lg text-xs"
              />
              <select
                value={kycCountry}
                onChange={(e) => setKycCountry(e.target.value)}
                className="matrix-input h-9 px-3 rounded-lg text-xs"
              >
                {(jurisdictions.length ? jurisdictions : [{ code: 'US', name: 'United States' }, { code: 'GB', name: 'United Kingdom' }, { code: 'IN', name: 'India' }, { code: 'SG', name: 'Singapore' }]).map((j) => (
                  <option key={j.code} value={j.code}>
                    {j.name} ({j.code}){j.restricted ? ' — Restricted' : ''}
                  </option>
                ))}
              </select>
              <input
                required
                type="date"
                value={kycDob}
                onChange={(e) => setKycDob(e.target.value)}
                className="matrix-input h-9 px-3 rounded-lg text-xs"
              />
              <input
                required
                maxLength={4}
                placeholder="ID Last 4 Digits"
                value={kycDocLast4}
                onChange={(e) => setKycDocLast4(e.target.value)}
                className="matrix-input h-9 px-3 rounded-lg text-xs font-mono"
              />
            </div>
            <button className="matrix-btn-secondary px-4 py-2 rounded-lg text-xs text-[#8BFFAA] cursor-pointer">
              Submit KYC Verification
            </button>
          </form>

          <div className="space-y-3 pt-3 border-t border-[rgba(80,255,130,0.12)]">
            <div className="text-xs font-medium text-[#E2EDE6]">Responsible Trading Caps (USD)</div>
            <div className="grid grid-cols-3 gap-2">
              <label className="block">
                <span className="text-[10px] text-[#8EA697]">Daily Deposit</span>
                <input
                  type="number"
                  value={dailyDepositLimit}
                  onChange={(e) => setDailyDepositLimit(e.target.value)}
                  className="matrix-input w-full h-9 px-2.5 mt-1 rounded-lg text-xs font-mono"
                />
              </label>
              <label className="block">
                <span className="text-[10px] text-[#8EA697]">Daily Loss</span>
                <input
                  type="number"
                  value={dailyLossLimit}
                  onChange={(e) => setDailyLossLimit(e.target.value)}
                  className="matrix-input w-full h-9 px-2.5 mt-1 rounded-lg text-xs font-mono"
                />
              </label>
              <label className="block">
                <span className="text-[10px] text-[#8EA697]">Max Order</span>
                <input
                  type="number"
                  value={maxOrderExposure}
                  onChange={(e) => setMaxOrderExposure(e.target.value)}
                  className="matrix-input w-full h-9 px-2.5 mt-1 rounded-lg text-xs font-mono"
                />
              </label>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                onClick={async () => {
                  try {
                    await matrixApi.updateLimits({
                      dailyDepositLimitUsd: Number(dailyDepositLimit),
                      dailyLossLimitUsd: Number(dailyLossLimit),
                      maxOrderExposureUsd: Number(maxOrderExposure),
                      countryCode: kycCountry,
                    });
                    await onAuthUpdated();
                    onNotify('Responsible trading limits saved.', 'success');
                  } catch (err: any) {
                    onNotify(err.message, 'error');
                  }
                }}
                className="matrix-btn-primary px-4 py-2 rounded-lg text-xs cursor-pointer"
              >
                Save Limits
              </button>
              <button
                onClick={async () => {
                  try {
                    await matrixApi.updateLimits({ selfExcluded: !compliance?.selfExcluded });
                    await onAuthUpdated();
                    onNotify(
                      compliance?.selfExcluded ? 'Self-exclusion lifted.' : 'Self-exclusion activated.',
                      'info'
                    );
                  } catch (err: any) {
                    onNotify(err.message, 'error');
                  }
                }}
                className="px-3.5 py-2 rounded-lg border border-rose-500/40 bg-rose-500/10 text-xs font-medium text-rose-300 cursor-pointer"
              >
                {compliance?.selfExcluded ? 'Lift Self-Exclusion' : 'Self-Exclude Trading'}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
