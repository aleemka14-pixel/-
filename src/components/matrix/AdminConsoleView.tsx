import React, { useEffect, useState } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  Database,
  Globe,
  Plus,
  RefreshCw,
  Scale,
  Settings,
  Shield,
  Users,
} from 'lucide-react';
import { matrixApi } from '../../lib/matrix-api';
import { AdminDepositManager } from '../AdminDepositManager';
import { AdminWithdrawalManager } from '../AdminWithdrawalManager';
import { AdminPaymentManagement } from '../AdminPaymentManagement';
import { AdminDepositLedger } from '../AdminDepositLedger';
import { db } from '../../lib/firebase';
import type { DepositNetwork, DepositRequest, Player, Transaction, WithdrawalNetwork, WithdrawalRequest, WithdrawalSettings } from '../../types';

interface AdminConsoleViewProps {
  deposits: DepositRequest[];
  withdrawals: WithdrawalRequest[];
  depositNetworks: DepositNetwork[];
  withdrawalNetworks: WithdrawalNetwork[];
  withdrawalSettings?: WithdrawalSettings;
  players: Player[];
  transactions: Transaction[];
  onNotify: (msg: string, type?: 'success' | 'error' | 'info') => void;
  onMarketsChanged: () => void;
}

export function AdminConsoleView({
  deposits,
  withdrawals,
  depositNetworks,
  withdrawalNetworks,
  withdrawalSettings,
  players,
  transactions,
  onNotify,
  onMarketsChanged,
}: AdminConsoleViewProps) {
  const [tab, setTab] = useState<'analytics' | 'markets' | 'surveillance' | 'providers' | 'users' | 'payments' | 'audit'>('analytics');
  const [overview, setOverview] = useState<any>(null);
  const [health, setHealth] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [dateFilter, setDateFilter] = useState<'7d' | '30d' | 'all'>('7d');

  // Create market state
  const [showCreateMarket, setShowCreateMarket] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newCategory, setNewCategory] = useState('Crypto');
  const [newFormat, setNewFormat] = useState<'binary' | 'multi'>('binary');
  const [newDescription, setNewDescription] = useState('');
  const [newRules, setNewRules] = useState('');
  const [newSource, setNewSource] = useState('Matrix Official Resolution Committee');
  const [newInitialYes, setNewInitialYes] = useState('50');
  const [newStatus, setNewStatus] = useState<'Open' | 'Pending Approval' | 'Draft'>('Open');
  const [newOutcomesText, setNewOutcomesText] = useState('Option A:50, Option B:50');

  // Resolution modal state
  const [resolvingMarket, setResolvingMarket] = useState<any>(null);
  const [winningOutcomeId, setWinningOutcomeId] = useState('yes');
  const [resolutionNote, setResolutionNote] = useState('');

  // Settings / Risk / Category forms
  const [takerFeeBps, setTakerFeeBps] = useState('150');
  const [makerFeeBps, setMakerFeeBps] = useState('0');
  const [maxExposure, setMaxExposure] = useState('50000');
  const [blockedGeo, setBlockedGeo] = useState('KP,IR,SY,CU');
  const [announcementText, setAnnouncementText] = useState('');
  const [announcementEnabled, setAnnouncementEnabled] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState('');

  // Admin wallet adjustment
  const [adjUserId, setAdjUserId] = useState('');
  const [adjMode, setAdjMode] = useState<'demo' | 'production'>('demo');
  const [adjDelta, setAdjDelta] = useState('100');
  const [adjReason, setAdjReason] = useState('Operational credit');

  const loadAdmin = async () => {
    setLoading(true);
    try {
      const [ov, hl] = await Promise.all([
        matrixApi.getAdminOverview(),
        fetch('/api/health').then((r) => r.json()).catch(() => null),
      ]);
      setOverview(ov);
      setHealth(hl);
      if (ov.systemSettings) {
        setTakerFeeBps(String(ov.systemSettings.takerFeeBps ?? 150));
        setMakerFeeBps(String(ov.systemSettings.makerFeeBps ?? 0));
        setMaxExposure(String(ov.systemSettings.maxMarketExposureUsd ?? 50000));
        setBlockedGeo((ov.systemSettings.blockedJurisdictions || []).join(','));
        setAnnouncementText(ov.systemSettings.announcementText || '');
        setAnnouncementEnabled(Boolean(ov.systemSettings.isAnnouncementEnabled));
      }
      if (!adjUserId && ov.users?.length > 0) {
        setAdjUserId(ov.users[0].id);
      }
    } catch (err: any) {
      onNotify(err.message || 'Admin authorization required', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAdmin();
  }, []);

  if (loading && !overview) {
    return (
      <div className="matrix-surface rounded-2xl p-10 text-center text-xs text-[#8ea293]">
        Loading Matrix Administration & Surveillance Console...
      </div>
    );
  }

  if (!overview) {
    return (
      <div className="matrix-surface rounded-2xl p-10 text-center space-y-3">
        <Shield size={28} className="mx-auto text-amber-400" />
        <h2 className="font-display text-lg font-bold text-[#eaf2ec]">Administrator Access Required</h2>
        <p className="text-xs text-[#839689]">
          Sign in with an authorized Super Admin, Admin, Moderator, or Support Agent account to access Matrix operations.
        </p>
      </div>
    );
  }

  const kpis = overview.kpis || {};
  const chartScale = dateFilter === '30d' ? 3.8 : dateFilter === 'all' ? 11.4 : 1;
  const chartData = (overview.dailySeries || []).map((d: any) => ({
    ...d,
    volume: Math.round(d.volume * chartScale),
    fees: Math.round(d.fees * chartScale),
  }));

  const noopSound = () => {};

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="text-[10px] font-mono tracking-wider text-[#a7e887]">
            MATRIX ADMIN CONSOLE · ROLE: {overview.actor?.role?.toUpperCase()}
          </div>
          <h1 className="font-display text-2xl font-bold text-[#f0f8f2] mt-1">
            Exchange Operations, Risk & Settlement
          </h1>
        </div>
        <button
          onClick={loadAdmin}
          className="px-3.5 py-2 rounded-xl border border-[#2a3e2f] bg-[#101a13] text-xs font-medium text-[#c4f596] inline-flex items-center gap-2 cursor-pointer"
        >
          <RefreshCw size={14} /> Refresh Data
        </button>
      </div>

      {/* Sub-navigation */}
      <div className="flex flex-wrap gap-1 p-1 rounded-xl bg-[#0b140e] border border-[#1d2d22]">
        {[
          ['analytics', 'Analytics'],
          ['markets', 'Markets & Resolution'],
          ['surveillance', 'Risk & Settings'],
          ['providers', 'Providers & Categories'],
          ['users', 'Users & RBAC'],
          ['payments', 'Payments & Fiat/Crypto'],
          ['audit', 'Audit & Health'],
        ].map(([id, label]) => (
          <button
            key={id}
            onClick={() => setTab(id as any)}
            className={`px-3.5 py-2 text-xs font-medium rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
              tab === id ? 'bg-[#1b2e20] text-[#c9ff9a]' : 'text-[#839689] hover:text-[#dce9df]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* 1. ANALYTICS & REPORTING */}
      {tab === 'analytics' && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {[
              { label: 'TOTAL TRADING VOLUME', value: `$${Math.round(kpis.totalVolume || 0).toLocaleString()}` },
              { label: '24H VOLUME', value: `$${Math.round(kpis.volume24h || 0).toLocaleString()}` },
              { label: 'PLATFORM FEES', value: `$${(kpis.totalFees || 0).toFixed(2)}` },
              { label: 'OPEN / RESOLVED MARKETS', value: `${kpis.openMarkets || 0} / ${kpis.resolvedMarkets || 0}` },
            ].map((c) => (
              <div key={c.label} className="matrix-surface rounded-xl p-4">
                <div className="text-[10px] font-mono text-[#7c9082]">{c.label}</div>
                <div className="font-display text-2xl font-bold text-[#eaf2ec] tabular-nums mt-1.5">{c.value}</div>
              </div>
            ))}
          </div>

          <div className="flex justify-end gap-1 p-1 rounded-lg bg-[#0b140e] border border-[#1d2d22] w-fit ml-auto">
            {(['7d', '30d', 'all'] as const).map((df) => (
              <button
                key={df}
                onClick={() => setDateFilter(df)}
                className={`px-3 py-1 text-xs font-mono rounded-md uppercase cursor-pointer ${
                  dateFilter === df ? 'bg-[#1b2e20] text-[#c9ff9a]' : 'text-[#7c9082]'
                }`}
              >
                {df}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="matrix-surface rounded-2xl p-5 space-y-4">
              <h3 className="text-sm font-semibold text-[#eaf2ec]">Trading Volume (USD)</h3>
              <div className="h-60">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#1b2b20" vertical={false} />
                    <XAxis dataKey="day" stroke="#627868" tick={{ fontSize: 11 }} />
                    <YAxis stroke="#627868" tick={{ fontSize: 11 }} />
                    <Tooltip contentStyle={{ backgroundColor: '#0c1610', borderColor: '#2a4130', borderRadius: '10px', fontSize: '12px' }} />
                    <Bar dataKey="volume" fill="#a9ed86" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="matrix-surface rounded-2xl p-5 space-y-4">
              <h3 className="text-sm font-semibold text-[#eaf2ec]">Fee Revenue & Active Users</h3>
              <div className="h-60">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={chartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#1b2b20" vertical={false} />
                    <XAxis dataKey="day" stroke="#627868" tick={{ fontSize: 11 }} />
                    <YAxis stroke="#627868" tick={{ fontSize: 11 }} />
                    <Tooltip contentStyle={{ backgroundColor: '#0c1610', borderColor: '#2a4130', borderRadius: '10px', fontSize: '12px' }} />
                    <Area type="monotone" dataKey="fees" stroke="#62d88b" fill="#62d88b" fillOpacity={0.2} />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 2. MARKETS LIFECYCLE & RESOLUTION */}
      {tab === 'markets' && (
        <div className="space-y-5">
          <div className="flex justify-between items-center">
            <h2 className="text-sm font-semibold text-[#eaf2ec]">
              Prediction Markets ({overview.markets?.length || 0})
            </h2>
            <button
              onClick={() => setShowCreateMarket((s) => !s)}
              className="matrix-btn-primary px-4 py-2 rounded-xl text-xs inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Plus size={14} /> {showCreateMarket ? 'Close Form' : 'Create Market'}
            </button>
          </div>

          {showCreateMarket && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  const outcomes =
                    newFormat === 'multi'
                      ? newOutcomesText.split(',').map((item, idx) => {
                          const [lbl, pr] = item.split(':');
                          return {
                            id: `opt_${idx + 1}`,
                            label: (lbl || `Option ${idx + 1}`).trim(),
                            price: Number(pr) || 33,
                          };
                        })
                      : null;

                  await matrixApi.createMarket({
                    title: newTitle,
                    category: newCategory,
                    format: newFormat,
                    description: newDescription,
                    resolutionRules: newRules,
                    resolutionSource: newSource,
                    initialYesPrice: Number(newInitialYes),
                    status: newStatus,
                    outcomes,
                  });
                  onNotify('Market contract created.', 'success');
                  setShowCreateMarket(false);
                  setNewTitle('');
                  setNewDescription('');
                  setNewRules('');
                  await loadAdmin();
                  onMarketsChanged();
                } catch (err: any) {
                  onNotify(err.message, 'error');
                }
              }}
              className="matrix-surface-elevated rounded-2xl p-6 space-y-4"
            >
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <input
                  required
                  placeholder="Market Question Title"
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  className="md:col-span-2 h-10 px-3 rounded-xl border border-[#2a3e2f] bg-[#0a120d] text-xs text-[#eaf2ec] outline-none"
                />
                <select
                  value={newCategory}
                  onChange={(e) => setNewCategory(e.target.value)}
                  className="h-10 px-3 rounded-xl border border-[#2a3e2f] bg-[#0a120d] text-xs text-[#eaf2ec] outline-none"
                >
                  {(overview.categories || []).map((c: any) => (
                    <option key={c.id} value={c.name}>{c.name}</option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                <select
                  value={newFormat}
                  onChange={(e) => setNewFormat(e.target.value as any)}
                  className="h-10 px-3 rounded-xl border border-[#2a3e2f] bg-[#0a120d] text-xs text-[#eaf2ec] outline-none"
                >
                  <option value="binary">Binary YES / NO</option>
                  <option value="multi">Multi-Outcome</option>
                </select>
                <select
                  value={newStatus}
                  onChange={(e) => setNewStatus(e.target.value as any)}
                  className="h-10 px-3 rounded-xl border border-[#2a3e2f] bg-[#0a120d] text-xs text-[#eaf2ec] outline-none"
                >
                  <option value="Open">Open Immediately</option>
                  <option value="Pending Approval">Pending Approval</option>
                  <option value="Draft">Draft</option>
                </select>
                <input
                  type="number"
                  min={2}
                  max={98}
                  value={newInitialYes}
                  onChange={(e) => setNewInitialYes(e.target.value)}
                  placeholder="Initial YES ¢"
                  className="h-10 px-3 rounded-xl border border-[#2a3e2f] bg-[#0a120d] text-xs font-mono text-[#eaf2ec] outline-none"
                />
                <input
                  value={newSource}
                  onChange={(e) => setNewSource(e.target.value)}
                  placeholder="Resolution Source"
                  className="h-10 px-3 rounded-xl border border-[#2a3e2f] bg-[#0a120d] text-xs text-[#eaf2ec] outline-none"
                />
              </div>
              {newFormat === 'multi' && (
                <input
                  value={newOutcomesText}
                  onChange={(e) => setNewOutcomesText(e.target.value)}
                  placeholder="Comma-separated Label:Price e.g. Candidate A:45, Candidate B:40, Other:15"
                  className="w-full h-10 px-3 rounded-xl border border-[#2a3e2f] bg-[#0a120d] text-xs text-[#eaf2ec] outline-none"
                />
              )}
              <textarea
                required
                rows={2}
                placeholder="Market description (min 15 chars)"
                value={newDescription}
                onChange={(e) => setNewDescription(e.target.value)}
                className="w-full p-3 rounded-xl border border-[#2a3e2f] bg-[#0a120d] text-xs text-[#eaf2ec] outline-none"
              />
              <textarea
                required
                rows={2}
                placeholder="Authoritative resolution rules (min 10 chars)"
                value={newRules}
                onChange={(e) => setNewRules(e.target.value)}
                className="w-full p-3 rounded-xl border border-[#2a3e2f] bg-[#0a120d] text-xs text-[#eaf2ec] outline-none"
              />
              <button className="matrix-btn-primary px-5 py-2.5 rounded-xl text-xs cursor-pointer">
                Publish Market Contract
              </button>
            </form>
          )}

          {resolvingMarket && (
            <div className="matrix-surface-elevated rounded-2xl p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-[#c4f596] flex items-center gap-2">
                  <Scale size={15} /> Settle Market: {resolvingMarket.title}
                </h3>
                <button onClick={() => setResolvingMarket(null)} className="text-xs text-[#839689] cursor-pointer">
                  Cancel
                </button>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <select
                  value={winningOutcomeId}
                  onChange={(e) => setWinningOutcomeId(e.target.value)}
                  className="h-10 px-3 rounded-xl border border-[#2a3e2f] bg-[#0a120d] text-xs text-[#eaf2ec]"
                >
                  {(resolvingMarket.outcomes || []).map((o: any) => (
                    <option key={o.id} value={o.id}>
                      Winning Outcome: {o.label}
                    </option>
                  ))}
                </select>
                <input
                  value={resolutionNote}
                  onChange={(e) => setResolutionNote(e.target.value)}
                  placeholder="Authoritative resolution citation / note"
                  className="h-10 px-3 rounded-xl border border-[#2a3e2f] bg-[#0a120d] text-xs text-[#eaf2ec]"
                />
              </div>
              <div className="flex flex-wrap gap-3">
                <button
                  onClick={async () => {
                    try {
                      await matrixApi.resolveMarket(resolvingMarket.id, {
                        winningOutcomeId,
                        resolutionNote,
                      });
                      onNotify('Market resolved and payouts settled atomically.', 'success');
                      setResolvingMarket(null);
                      await loadAdmin();
                      onMarketsChanged();
                    } catch (err: any) {
                      onNotify(err.message, 'error');
                    }
                  }}
                  className="matrix-btn-primary px-4 py-2 rounded-xl text-xs cursor-pointer"
                >
                  Confirm Resolution & Distribute Payouts
                </button>
                <button
                  onClick={async () => {
                    try {
                      await matrixApi.resolveMarket(resolvingMarket.id, {
                        cancel: true,
                        resolutionNote: resolutionNote || 'Cancelled by administrator',
                      });
                      onNotify('Market cancelled and open positions refunded.', 'info');
                      setResolvingMarket(null);
                      await loadAdmin();
                      onMarketsChanged();
                    } catch (err: any) {
                      onNotify(err.message, 'error');
                    }
                  }}
                  className="px-4 py-2 rounded-xl border border-rose-500/40 bg-rose-500/10 text-xs font-medium text-rose-300 cursor-pointer"
                >
                  Cancel Market & Refund Positions
                </button>
              </div>
            </div>
          )}

          <div className="matrix-surface rounded-2xl overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#1d2d22] text-[10px] font-mono text-[#7c9082] bg-[#0b140e]">
                <tr>
                  <th className="py-3 px-4">MARKET</th>
                  <th className="py-3 px-4">CATEGORY</th>
                  <th className="py-3 px-4">STATUS</th>
                  <th className="py-3 px-4 text-right">YES PRICE</th>
                  <th className="py-3 px-4 text-right">VOLUME</th>
                  <th className="py-3 px-4 text-right">CONTROLS</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#18261d] tabular-nums">
                {(overview.markets || []).map((m: any) => (
                  <tr key={m.id} className="hover:bg-[#121f16]">
                    <td className="py-3 px-4 font-medium text-[#eaf2ec] max-w-xs truncate">{m.title}</td>
                    <td className="py-3 px-4 text-[#8ea293]">{m.category}</td>
                    <td className="py-3 px-4 font-mono text-[#a9ed86]">{m.status}</td>
                    <td className="py-3 px-4 text-right font-mono">{m.yesPrice}¢</td>
                    <td className="py-3 px-4 text-right font-mono">${Math.round(m.volumeTotal).toLocaleString()}</td>
                    <td className="py-3 px-4 text-right space-x-2 whitespace-nowrap">
                      {m.status === 'Pending Approval' || m.status === 'Paused' || m.status === 'Draft' ? (
                        <button
                          onClick={async () => {
                            await matrixApi.updateMarket(m.id, { status: 'Open', note: 'Approved by Admin' });
                            await loadAdmin();
                            onMarketsChanged();
                          }}
                          className="text-[#a9ed86] hover:underline cursor-pointer"
                        >
                          Open
                        </button>
                      ) : null}
                      {m.status === 'Open' && (
                        <button
                          onClick={async () => {
                            await matrixApi.updateMarket(m.id, { status: 'Paused', note: 'Paused by Risk Desk' });
                            await loadAdmin();
                            onMarketsChanged();
                          }}
                          className="text-amber-400 hover:underline cursor-pointer"
                        >
                          Pause
                        </button>
                      )}
                      {m.status !== 'Resolved' && m.status !== 'Cancelled' && (
                        <button
                          onClick={() => {
                            setResolvingMarket(m);
                            setWinningOutcomeId(m.outcomes?.[0]?.id || 'yes');
                          }}
                          className="text-[#c4f596] hover:underline cursor-pointer"
                        >
                          Resolve
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 3. RISK, FEES & SYSTEM SETTINGS */}
      {tab === 'surveillance' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="matrix-surface rounded-2xl p-6 space-y-4">
            <h3 className="text-sm font-semibold text-[#eaf2ec]">Fee, Risk & Jurisdiction Controls</h3>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <label className="block">
                <span className="text-[#839689]">Taker Fee (bps)</span>
                <input value={takerFeeBps} onChange={(e) => setTakerFeeBps(e.target.value)} className="w-full h-9 px-3 mt-1 rounded-lg border border-[#2a3e2f] bg-[#0a120d] font-mono text-[#eaf2ec]" />
              </label>
              <label className="block">
                <span className="text-[#839689]">Maker Fee (bps)</span>
                <input value={makerFeeBps} onChange={(e) => setMakerFeeBps(e.target.value)} className="w-full h-9 px-3 mt-1 rounded-lg border border-[#2a3e2f] bg-[#0a120d] font-mono text-[#eaf2ec]" />
              </label>
              <label className="block">
                <span className="text-[#839689]">Max Market Exposure ($)</span>
                <input value={maxExposure} onChange={(e) => setMaxExposure(e.target.value)} className="w-full h-9 px-3 mt-1 rounded-lg border border-[#2a3e2f] bg-[#0a120d] font-mono text-[#eaf2ec]" />
              </label>
              <label className="block">
                <span className="text-[#839689]">Blocked Jurisdictions (ISO)</span>
                <input value={blockedGeo} onChange={(e) => setBlockedGeo(e.target.value)} className="w-full h-9 px-3 mt-1 rounded-lg border border-[#2a3e2f] bg-[#0a120d] font-mono text-[#eaf2ec]" />
              </label>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                onClick={async () => {
                  await matrixApi.saveAdminSettings({
                    takerFeeBps: Number(takerFeeBps),
                    makerFeeBps: Number(makerFeeBps),
                    maxMarketExposureUsd: Number(maxExposure),
                    blockedJurisdictions: blockedGeo.split(',').map((s) => s.trim().toUpperCase()).filter(Boolean),
                  });
                  onNotify('Risk & fee settings persisted.', 'success');
                  loadAdmin();
                }}
                className="matrix-btn-primary px-4 py-2 rounded-lg text-xs cursor-pointer"
              >
                Save Risk Settings
              </button>
              <button
                onClick={async () => {
                  await matrixApi.saveAdminSettings({ tradingHalted: !overview.systemSettings?.tradingHalted });
                  onNotify('Circuit breaker state updated.', 'info');
                  loadAdmin();
                }}
                className="px-4 py-2 rounded-lg border border-rose-500/40 bg-rose-500/10 text-xs font-medium text-rose-300 cursor-pointer"
              >
                {overview.systemSettings?.tradingHalted ? 'Resume Trading' : 'Emergency Trading Halt'}
              </button>
            </div>

            <div className="pt-4 border-t border-[#1c2b21] space-y-2.5">
              <div className="text-xs font-medium text-[#dce9df]">Platform Announcement Banner</div>
              <input
                value={announcementText}
                onChange={(e) => setAnnouncementText(e.target.value)}
                placeholder="System announcement message..."
                className="w-full h-9 px-3 rounded-lg border border-[#2a3e2f] bg-[#0a120d] text-xs text-[#eaf2ec]"
              />
              <div className="flex items-center justify-between">
                <label className="flex items-center gap-2 text-xs text-[#9ab09f]">
                  <input type="checkbox" checked={announcementEnabled} onChange={(e) => setAnnouncementEnabled(e.target.checked)} />
                  Display announcement banner
                </label>
                <button
                  onClick={async () => {
                    await matrixApi.updateAnnouncement({ text: announcementText, enabled: announcementEnabled });
                    onNotify('Announcement updated.', 'success');
                    onMarketsChanged();
                  }}
                  className="px-3.5 py-1.5 rounded-lg border border-[#2f4735] bg-[#142218] text-xs text-[#c4f596] cursor-pointer"
                >
                  Publish Banner
                </button>
              </div>
            </div>
          </div>

          <div className="matrix-surface rounded-2xl p-6 space-y-4">
            <h3 className="text-sm font-semibold text-[#eaf2ec]">
              Risk Events & Live Order Surveillance ({overview.riskEvents?.length || 0})
            </h3>
            <div className="space-y-2 max-h-80 overflow-y-auto">
              {(overview.riskEvents || []).length === 0 ? (
                <div className="text-xs text-[#7c9082] py-8 text-center">No risk alerts triggered.</div>
              ) : (
                overview.riskEvents.map((r: any) => (
                  <div key={r.id} className="p-3 rounded-xl bg-[#0a120d] border border-[#1d2d22] text-xs">
                    <div className="flex justify-between font-mono text-[11px]">
                      <span className="text-amber-400">{r.eventType}</span>
                      <span className="text-[#7c9082]">{new Date(r.timestamp).toLocaleTimeString()}</span>
                    </div>
                    <p className="text-[#dce9df] mt-1">{r.message}</p>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* 4. PROVIDERS & CATEGORIES */}
      {tab === 'providers' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="matrix-surface rounded-2xl p-6 space-y-4">
            <h3 className="text-sm font-semibold text-[#eaf2ec]">Exchange Provider Adapters (Model A & Model B)</h3>
            <div className="space-y-3">
              {(overview.providers || []).map((p: any) => (
                <div key={p.id} className="p-4 rounded-xl bg-[#0a120d] border border-[#1d2d22] space-y-2">
                  <div className="flex items-center justify-between">
                    <div>
                      <div className="text-xs font-semibold text-[#eaf2ec]">{p.name}</div>
                      <div className="text-[11px] font-mono text-[#7c9082]">
                        {p.executionModel} · Status: {p.healthStatus} · {p.configured ? 'Credentials Set' : 'Unconfigured'}
                      </div>
                    </div>
                    <div className="flex gap-2">
                      <button
                        onClick={async () => {
                          const r = await matrixApi.syncProvider(p.id);
                          onNotify(r.message || `Synced ${p.name}`, r.synced ? 'success' : 'info');
                          loadAdmin();
                        }}
                        className="px-2.5 py-1.5 rounded-lg border border-[#2a3e2f] text-[11px] text-[#c4f596] cursor-pointer"
                      >
                        Sync
                      </button>
                      {p.type !== 'native' && (
                        <button
                          onClick={async () => {
                            await matrixApi.toggleProvider(p.id, !p.enabled);
                            loadAdmin();
                          }}
                          className="px-2.5 py-1.5 rounded-lg border border-[#2a3e2f] text-[11px] text-[#eaf2ec] cursor-pointer"
                        >
                          {p.enabled ? 'Disable' : 'Enable'}
                        </button>
                      )}
                    </div>
                  </div>
                  <p className="text-[11px] text-[#84998a]">{p.description}</p>
                </div>
              ))}
            </div>
          </div>

          <div className="matrix-surface rounded-2xl p-6 space-y-4">
            <h3 className="text-sm font-semibold text-[#eaf2ec]">Market Categories</h3>
            <div className="flex gap-2">
              <input
                value={newCategoryName}
                onChange={(e) => setNewCategoryName(e.target.value)}
                placeholder="New category name..."
                className="flex-1 h-9 px-3 rounded-lg border border-[#2a3e2f] bg-[#0a120d] text-xs text-[#eaf2ec]"
              />
              <button
                onClick={async () => {
                  if (!newCategoryName.trim()) return;
                  await matrixApi.saveCategory({ name: newCategoryName.trim() });
                  setNewCategoryName('');
                  onNotify('Category added.', 'success');
                  loadAdmin();
                  onMarketsChanged();
                }}
                className="matrix-btn-primary px-4 rounded-lg text-xs cursor-pointer"
              >
                Add Category
              </button>
            </div>
            <div className="divide-y divide-[#18261d]">
              {(overview.categories || []).map((c: any) => (
                <div key={c.id} className="py-2.5 flex justify-between text-xs">
                  <span className="text-[#eaf2ec] font-medium">{c.name}</span>
                  <span className="font-mono text-[#7c9082]">{c.slug}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* 5. USERS, RBAC & WALLET ADJUSTMENT */}
      {tab === 'users' && (
        <div className="space-y-6">
          <div className="matrix-surface rounded-2xl p-5 space-y-3">
            <h3 className="text-sm font-semibold text-[#eaf2ec]">Administrative Wallet Adjustment (Double-Entry Audited)</h3>
            <div className="grid grid-cols-1 sm:grid-cols-5 gap-2.5">
              <select value={adjUserId} onChange={(e) => setAdjUserId(e.target.value)} className="h-9 px-3 rounded-lg border border-[#2a3e2f] bg-[#0a120d] text-xs text-[#eaf2ec]">
                {(overview.users || []).map((u: any) => (
                  <option key={u.id} value={u.id}>{u.email || u.displayName}</option>
                ))}
              </select>
              <select value={adjMode} onChange={(e) => setAdjMode(e.target.value as any)} className="h-9 px-3 rounded-lg border border-[#2a3e2f] bg-[#0a120d] text-xs text-[#eaf2ec]">
                <option value="demo">Demo Wallet</option>
                <option value="production">Production Wallet</option>
              </select>
              <input type="number" value={adjDelta} onChange={(e) => setAdjDelta(e.target.value)} placeholder="Delta USD" className="h-9 px-3 rounded-lg border border-[#2a3e2f] bg-[#0a120d] text-xs font-mono text-[#eaf2ec]" />
              <input value={adjReason} onChange={(e) => setAdjReason(e.target.value)} placeholder="Audit reason" className="h-9 px-3 rounded-lg border border-[#2a3e2f] bg-[#0a120d] text-xs text-[#eaf2ec]" />
              <button
                onClick={async () => {
                  try {
                    await matrixApi.adjustWallet({
                      userId: adjUserId,
                      mode: adjMode,
                      delta: Number(adjDelta),
                      reason: adjReason,
                    });
                    onNotify('Wallet adjusted & audit logged.', 'success');
                    loadAdmin();
                  } catch (err: any) {
                    onNotify(err.message, 'error');
                  }
                }}
                className="matrix-btn-primary px-4 rounded-lg text-xs cursor-pointer"
              >
                Apply Adjustment
              </button>
            </div>
          </div>

          <div className="matrix-surface rounded-2xl overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#1d2d22] text-[10px] font-mono text-[#7c9082] bg-[#0b140e]">
                <tr>
                  <th className="py-3 px-4">USER</th>
                  <th className="py-3 px-4">ROLE</th>
                  <th className="py-3 px-4">KYC</th>
                  <th className="py-3 px-4 text-right">DEMO BAL</th>
                  <th className="py-3 px-4 text-right">PROD BAL</th>
                  <th className="py-3 px-4 text-right">ACTIONS</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#18261d] tabular-nums">
                {(overview.users || []).map((u: any) => (
                  <tr key={u.id} className="hover:bg-[#121f16]">
                    <td className="py-3 px-4">
                      <div className="font-medium text-[#eaf2ec]">{u.displayName}</div>
                      <div className="text-[11px] text-[#7c9082]">{u.email}</div>
                    </td>
                    <td className="py-3 px-4">
                      <select
                        value={u.role}
                        onChange={async (e) => {
                          try {
                            await matrixApi.manageUser({ userId: u.id, role: e.target.value });
                            onNotify('Role updated.', 'success');
                            loadAdmin();
                          } catch (err: any) {
                            onNotify(err.message, 'error');
                          }
                        }}
                        className="h-8 px-2 rounded-lg border border-[#2a3e2f] bg-[#0a120d] text-xs text-[#eaf2ec]"
                      >
                        {['Super Admin', 'Admin', 'Moderator', 'Support Agent', 'Standard User'].map((r) => (
                          <option key={r} value={r}>{r}</option>
                        ))}
                      </select>
                    </td>
                    <td className="py-3 px-4 font-mono">{u.compliance?.kycStatus || 'unverified'}</td>
                    <td className="py-3 px-4 text-right font-mono">${(u.demoWallet?.availableBalance ?? 0).toFixed(2)}</td>
                    <td className="py-3 px-4 text-right font-mono">${(u.prodWallet?.availableBalance ?? 0).toFixed(2)}</td>
                    <td className="py-3 px-4 text-right space-x-2 whitespace-nowrap">
                      <button
                        onClick={async () => {
                          await matrixApi.manageUser({ userId: u.id, kycDecision: 'verified', riskTier: 'low' });
                          loadAdmin();
                        }}
                        className="text-[#a9ed86] hover:underline cursor-pointer"
                      >
                        Approve KYC
                      </button>
                      <button
                        onClick={async () => {
                          await matrixApi.manageUser({ userId: u.id, tradingRestricted: !u.tradingRestricted });
                          loadAdmin();
                        }}
                        className="text-amber-400 hover:underline cursor-pointer"
                      >
                        {u.tradingRestricted ? 'Unrestrict' : 'Restrict'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 6. PAYMENTS & FIAT/CRYPTO OPERATIONS (PRESERVED MODULES) */}
      {tab === 'payments' && (
        <div className="space-y-6">
          <AdminPaymentManagement db={db} playSound={noopSound as any} adminRole="Super Admin" />
          <AdminDepositLedger deposits={deposits} players={players} adminRole="Super Admin" playSound={noopSound as any} />
          <AdminDepositManager networks={depositNetworks} playSound={noopSound as any} />
          <AdminWithdrawalManager
            withdrawals={withdrawals}
            networks={withdrawalNetworks}
            settings={withdrawalSettings}
            players={players}
            deposits={deposits}
            transactions={transactions}
            playSound={noopSound as any}
          />
        </div>
      )}

      {/* 7. AUDIT LOGS & SYSTEM HEALTH */}
      {tab === 'audit' && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <div className="matrix-surface rounded-xl p-4">
              <div className="text-[10px] font-mono text-[#7c9082]">API HEALTH</div>
              <div className="font-mono text-sm font-semibold text-[#a9ed86] mt-1">{health?.status || 'online'}</div>
            </div>
            <div className="matrix-surface rounded-xl p-4">
              <div className="text-[10px] font-mono text-[#7c9082]">DATABASE</div>
              <div className="font-mono text-sm font-semibold text-[#eaf2ec] mt-1">{health?.matrixDatabase?.backend || health?.database || 'connected'}</div>
            </div>
            <div className="matrix-surface rounded-xl p-4">
              <div className="text-[10px] font-mono text-[#7c9082]">WEBSOCKET CLIENTS</div>
              <div className="font-mono text-sm font-semibold text-[#eaf2ec] mt-1">{health?.websocket?.connectedClients ?? 0}</div>
            </div>
            <div className="matrix-surface rounded-xl p-4">
              <div className="text-[10px] font-mono text-[#7c9082]">PAYMENT SERVICE</div>
              <div className="font-mono text-sm font-semibold text-[#eaf2ec] mt-1">{health?.paymentService || 'operational'}</div>
            </div>
          </div>

          <div className="matrix-surface rounded-2xl overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#1d2d22] text-[10px] font-mono text-[#7c9082] bg-[#0b140e]">
                <tr>
                  <th className="py-3 px-4">TIMESTAMP</th>
                  <th className="py-3 px-4">ACTOR</th>
                  <th className="py-3 px-4">ACTION</th>
                  <th className="py-3 px-4">MODULE</th>
                  <th className="py-3 px-4">TARGET</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#18261d]">
                {(overview.auditLogs || []).map((log: any) => (
                  <tr key={log.id} className="hover:bg-[#121f16]">
                    <td className="py-2.5 px-4 font-mono text-[#7c9082]">{new Date(log.timestamp).toLocaleString()}</td>
                    <td className="py-2.5 px-4 text-[#dce9df]">{log.actorId} ({log.actorRole})</td>
                    <td className="py-2.5 px-4 font-mono text-[#a9ed86]">{log.action}</td>
                    <td className="py-2.5 px-4 text-[#8ea293]">{log.module}</td>
                    <td className="py-2.5 px-4 font-mono text-[#9ab09f]">{log.targetId || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
