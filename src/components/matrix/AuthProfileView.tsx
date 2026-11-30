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

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      if (isSupabaseConfigured()) {
        await supabaseClient.signInWithEmail(email, password).catch(() => null);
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
      onNotify(err.message || 'Sign in failed', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      if (isSupabaseConfigured()) {
        await supabaseClient.signUpWithEmail(email, password, displayName).catch(() => null);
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
      onNotify(err.message || 'Registration failed', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleDemoWalletConnect = async () => {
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

  if (!currentUser) {
    return (
      <div className="max-w-lg mx-auto py-8">
        <div className="matrix-surface-elevated rounded-2xl p-6 sm:p-8 space-y-6">
          <div className="space-y-2">
            <MatrixLogoMark height={36} framed />
            <div className="text-[10px] font-mono tracking-wider text-[#a7e887]">MATRIX IDENTITY</div>
            <h1 className="font-display text-2xl font-bold text-[#f0f8f2] mt-1">
              {authTab === 'login' ? 'Sign in to Matrix' : authTab === 'register' ? 'Create Matrix Account' : 'Reset Password'}
            </h1>
            <p className="text-xs text-[#839689] mt-1">
              Access your portfolio, server-side clearing ledger, and compliance profile.
            </p>
          </div>

          <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[#0a120d] border border-[#1d2d22]">
            {(['login', 'register', 'reset'] as const).map((t) => (
              <button
                key={t}
                onClick={() => setAuthTab(t)}
                className={`py-2 text-xs font-medium rounded-lg capitalize cursor-pointer ${
                  authTab === t ? 'bg-[#1b2e20] text-[#c9ff9a]' : 'text-[#839689]'
                }`}
              >
                {t === 'reset' ? 'Reset' : t}
              </button>
            ))}
          </div>

          {authTab === 'login' && (
            <form onSubmit={handleLogin} className="space-y-4">
              <label className="block space-y-1.5">
                <span className="text-xs text-[#91a596]">Email Address</span>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl border border-[#2a3e2f] bg-[#0a120d] text-sm text-[#eaf2ec] outline-none focus:border-[#a9ed86]"
                  placeholder="trader@domain.com"
                />
              </label>
              <label className="block space-y-1.5">
                <span className="text-xs text-[#91a596]">Password</span>
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl border border-[#2a3e2f] bg-[#0a120d] text-sm text-[#eaf2ec] outline-none focus:border-[#a9ed86]"
                  placeholder="••••••••"
                />
              </label>
              {mfaRequired && (
                <label className="block space-y-1.5">
                  <span className="text-xs text-[#a9ed86]">MFA Code (Default test pin: 654321)</span>
                  <input
                    type="text"
                    required
                    value={mfaCode}
                    onChange={(e) => setMfaCode(e.target.value)}
                    className="w-full h-10 px-3 rounded-xl border border-[#a9ed86] bg-[#0a120d] text-sm font-mono text-[#eaf2ec] outline-none"
                    placeholder="654321"
                  />
                </label>
              )}
              <button disabled={busy} className="matrix-btn-primary w-full py-3 rounded-xl text-xs cursor-pointer">
                {busy ? 'Authenticating...' : 'Sign In'}
              </button>
            </form>
          )}

          {authTab === 'register' && (
            <form onSubmit={handleRegister} className="space-y-4">
              <label className="block space-y-1.5">
                <span className="text-xs text-[#91a596]">Display Name</span>
                <input
                  type="text"
                  required
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl border border-[#2a3e2f] bg-[#0a120d] text-sm text-[#eaf2ec] outline-none focus:border-[#a9ed86]"
                  placeholder="Alex Mercer"
                />
              </label>
              <label className="block space-y-1.5">
                <span className="text-xs text-[#91a596]">Email Address</span>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl border border-[#2a3e2f] bg-[#0a120d] text-sm text-[#eaf2ec] outline-none focus:border-[#a9ed86]"
                  placeholder="trader@domain.com"
                />
              </label>
              <label className="block space-y-1.5">
                <span className="text-xs text-[#91a596]">Password (min 8 chars)</span>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl border border-[#2a3e2f] bg-[#0a120d] text-sm text-[#eaf2ec] outline-none focus:border-[#a9ed86]"
                  placeholder="Minimum 8 characters"
                />
              </label>
              <button disabled={busy} className="matrix-btn-primary w-full py-3 rounded-xl text-xs cursor-pointer">
                {busy ? 'Creating Account...' : 'Create Matrix Account'}
              </button>
            </form>
          )}

          {authTab === 'reset' && (
            <div className="space-y-4">
              <label className="block space-y-1.5">
                <span className="text-xs text-[#91a596]">Account Email</span>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl border border-[#2a3e2f] bg-[#0a120d] text-sm text-[#eaf2ec] outline-none"
                />
              </label>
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
                className="w-full py-2.5 rounded-xl border border-[#2a3e2f] bg-[#101a13] text-xs font-medium text-[#c4f596] cursor-pointer"
              >
                Request Reset Token
              </button>
              <div className="grid grid-cols-2 gap-2 pt-2">
                <input
                  placeholder="Reset Token"
                  value={resetToken}
                  onChange={(e) => setResetToken(e.target.value)}
                  className="h-10 px-3 rounded-xl border border-[#2a3e2f] bg-[#0a120d] text-xs font-mono text-[#eaf2ec] outline-none"
                />
                <input
                  type="password"
                  placeholder="New Password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="h-10 px-3 rounded-xl border border-[#2a3e2f] bg-[#0a120d] text-xs text-[#eaf2ec] outline-none"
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
                className="matrix-btn-primary w-full py-2.5 rounded-xl text-xs cursor-pointer"
              >
                Confirm Password Reset
              </button>
            </div>
          )}

          <div className="pt-4 border-t border-[rgba(80,255,130,0.15)] space-y-2">
            <button
              type="button"
              disabled={busy}
              onClick={handleDemoWalletConnect}
              className="w-full py-2.5 px-4 rounded-xl border border-[rgba(80,255,130,0.22)] bg-[#0B1510] hover:bg-[#174D2C]/40 text-xs font-semibold text-[#39FF79] flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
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
          <div className="text-[10px] font-mono tracking-wider text-[#a7e887]">ACCOUNT & COMPLIANCE</div>
          <h1 className="font-display text-2xl font-bold text-[#f0f8f2] mt-1">
            {currentUser.displayName}
          </h1>
          <div className="text-xs text-[#839689] mt-1 flex flex-wrap items-center gap-2">
            <span>{currentUser.email}</span>
            <span aria-hidden="true">·</span>
            <span className="text-[#a9ed86]">{currentUser.role}</span>
            <span aria-hidden="true">·</span>
            <span>{currentUser.emailVerified ? 'Email Verified' : 'Email Unverified'}</span>
          </div>
        </div>
        <button
          onClick={handleSignOut}
          className="px-4 py-2 rounded-xl border border-[#2a3e2f] bg-[#101a13] hover:border-rose-400/60 text-xs font-medium text-[#eaf2ec] inline-flex items-center gap-2 cursor-pointer"
        >
          <LogOut size={14} /> Sign Out
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Security, Email Verification & MFA */}
        <div className="matrix-surface rounded-2xl p-6 space-y-5">
          <h2 className="text-sm font-semibold text-[#eaf2ec] flex items-center gap-2">
            <KeyRound size={15} className="text-[#a9ed86]" /> Security & Multi-Factor Auth
          </h2>

          {!currentUser.emailVerified && (
            <div className="p-4 rounded-xl bg-[#0a120d] border border-[#263a2b] space-y-2.5">
              <div className="text-xs font-medium text-[#eaf2ec]">Verify Email Address</div>
              <div className="flex gap-2">
                <input
                  value={verifyCode}
                  onChange={(e) => setVerifyCode(e.target.value)}
                  placeholder="6-digit code"
                  className="flex-1 h-9 px-3 rounded-lg border border-[#2a3e2f] bg-[#080e0b] text-xs font-mono text-[#eaf2ec] outline-none"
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

          <div className="flex items-center justify-between p-4 rounded-xl bg-[#0a120d] border border-[#1d2d22]">
            <div>
              <div className="text-xs font-semibold text-[#eaf2ec]">Two-Factor Authentication (MFA)</div>
              <div className="text-[11px] text-[#7c9082] mt-0.5">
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
              className="px-3.5 py-2 rounded-lg border border-[#2f4735] bg-[#142218] text-xs font-medium text-[#c4f596] cursor-pointer"
            >
              {currentUser.mfaEnabled ? 'Disable MFA' : 'Enable MFA'}
            </button>
          </div>

          <div className="space-y-2">
            <div className="text-[11px] font-mono text-[#7c9082]">ACTIVE SESSIONS ({sessions.length})</div>
            {sessions.slice(0, 4).map((s) => (
              <div key={s.id} className="p-3 rounded-xl bg-[#0a120d] border border-[#1b2920] flex justify-between text-xs">
                <div>
                  <div className="text-[#dce9df] truncate max-w-[220px]">{s.userAgent}</div>
                  <div className="text-[10px] font-mono text-[#738779]">IP {s.ip} · Active {new Date(s.lastSeenAt).toLocaleTimeString()}</div>
                </div>
                <span className="text-[11px] font-mono text-[#a9ed86]">Active</span>
              </div>
            ))}
          </div>
        </div>

        {/* KYC & Responsible Trading */}
        <div className="matrix-surface rounded-2xl p-6 space-y-5">
          <h2 className="text-sm font-semibold text-[#eaf2ec] flex items-center gap-2">
            <UserCheck size={15} className="text-[#a9ed86]" /> Compliance, KYC & Responsible Trading
          </h2>

          <div className="grid grid-cols-2 gap-3 text-xs">
            <div className="p-3 rounded-xl bg-[#0a120d] border border-[#1d2d22]">
              <div className="text-[10px] font-mono text-[#7c9082]">KYC STATUS</div>
              <div className="font-semibold text-[#c4f596] capitalize mt-1">
                {compliance?.kycStatus || 'unverified'}
              </div>
            </div>
            <div className="p-3 rounded-xl bg-[#0a120d] border border-[#1d2d22]">
              <div className="text-[10px] font-mono text-[#7c9082]">RISK TIER</div>
              <div className="font-semibold text-[#eaf2ec] capitalize mt-1">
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
            className="space-y-3 pt-2 border-t border-[#1c2b21]"
          >
            <div className="text-xs font-medium text-[#dce9df]">Identity Verification (KYC Adapter)</div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <input
                required
                placeholder="Legal Full Name"
                value={kycFullName}
                onChange={(e) => setKycFullName(e.target.value)}
                className="h-9 px-3 rounded-lg border border-[#2a3e2f] bg-[#0a120d] text-xs text-[#eaf2ec] outline-none"
              />
              <select
                value={kycCountry}
                onChange={(e) => setKycCountry(e.target.value)}
                className="h-9 px-3 rounded-lg border border-[#2a3e2f] bg-[#0a120d] text-xs text-[#eaf2ec] outline-none"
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
                className="h-9 px-3 rounded-lg border border-[#2a3e2f] bg-[#0a120d] text-xs text-[#eaf2ec] outline-none"
              />
              <input
                required
                maxLength={4}
                placeholder="ID Last 4 Digits"
                value={kycDocLast4}
                onChange={(e) => setKycDocLast4(e.target.value)}
                className="h-9 px-3 rounded-lg border border-[#2a3e2f] bg-[#0a120d] text-xs font-mono text-[#eaf2ec] outline-none"
              />
            </div>
            <button className="px-4 py-2 rounded-lg border border-[#2f4735] bg-[#142218] text-xs font-medium text-[#c4f596] cursor-pointer">
              Submit KYC Verification
            </button>
          </form>

          <div className="space-y-3 pt-3 border-t border-[#1c2b21]">
            <div className="text-xs font-medium text-[#dce9df]">Responsible Trading Caps (USD)</div>
            <div className="grid grid-cols-3 gap-2">
              <label className="block">
                <span className="text-[10px] text-[#7c9082]">Daily Deposit</span>
                <input
                  type="number"
                  value={dailyDepositLimit}
                  onChange={(e) => setDailyDepositLimit(e.target.value)}
                  className="w-full h-9 px-2.5 mt-1 rounded-lg border border-[#2a3e2f] bg-[#0a120d] text-xs font-mono text-[#eaf2ec]"
                />
              </label>
              <label className="block">
                <span className="text-[10px] text-[#7c9082]">Daily Loss</span>
                <input
                  type="number"
                  value={dailyLossLimit}
                  onChange={(e) => setDailyLossLimit(e.target.value)}
                  className="w-full h-9 px-2.5 mt-1 rounded-lg border border-[#2a3e2f] bg-[#0a120d] text-xs font-mono text-[#eaf2ec]"
                />
              </label>
              <label className="block">
                <span className="text-[10px] text-[#7c9082]">Max Order</span>
                <input
                  type="number"
                  value={maxOrderExposure}
                  onChange={(e) => setMaxOrderExposure(e.target.value)}
                  className="w-full h-9 px-2.5 mt-1 rounded-lg border border-[#2a3e2f] bg-[#0a120d] text-xs font-mono text-[#eaf2ec]"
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
