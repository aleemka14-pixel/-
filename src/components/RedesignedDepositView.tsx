import React, { useState, useMemo, useRef, memo } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { 
  ArrowLeft, Check, Clock, Sparkles, 
  CheckCircle2, Shield, HelpCircle, RefreshCw,
  Wallet, ArrowUpRight, ExternalLink, Info,
  ShieldAlert, X, DollarSign, CheckCircle,
  CreditCard, Smartphone, ShieldCheck, Coins
} from 'lucide-react';
import { DepositRequest, Player, PaymentSettings } from '../types.ts';
import { auth } from '../lib/firebase.ts';

interface RedesignedDepositViewProps {
  currentPlayer?: Player;
  deposits?: DepositRequest[];
  paymentSettings?: PaymentSettings;
  onBack: () => void;
  onDeposit?: (
    amount: number, 
    method: string, 
    details: string
  ) => void;
  preferredCurrency: string;
  rates: Record<string, number>;
  playSound: (sound: 'CLICK' | 'WIN' | 'LOSE' | 'BET' | 'SPIN') => void;
}

interface ToastNotification {
  id: string;
  type: 'success' | 'error' | 'info';
  message: string;
}

export const RedesignedDepositView = memo(function RedesignedDepositView({
  currentPlayer,
  deposits = [],
  paymentSettings,
  onBack,
  preferredCurrency,
  rates,
  playSound
}: RedesignedDepositViewProps) {

  const [activeMethod, setActiveMethod] = useState<'upi' | 'crypto'>('upi');
  const [upiAmount, setUpiAmount] = useState<string>('500');
  const [cryptoAmount, setCryptoAmount] = useState<string>('50');
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [toasts, setToasts] = useState<ToastNotification[]>([]);
  const [selectedTxForModal, setSelectedTxForModal] = useState<DepositRequest | null>(null);
  const activeIdempotencyKeyRef = useRef<string | null>(null);

  // Quick Amount Presets in INR for UPI
  const upiPresets = [100, 500, 1000, 2500, 5000, 10000, 25000, 50000];

  // Quick Amount Presets in USD for Crypto
  const cryptoPresets = [10, 25, 50, 100, 250, 500, 1000, 2500];

  // Toast Notification Handler
  const showToast = (message: string, type: 'success' | 'error' | 'info' = 'success') => {
    const id = Date.now().toString();
    setToasts(prev => [...prev, { id, message, type }]);
    setTimeout(() => {
      setToasts(prev => prev.filter(t => t.id !== id));
    }, 4000);
  };

  // Convert and format currency displays
  const availableBalanceFormatted = useMemo(() => {
    const bal = Number(currentPlayer?.walletBalance ?? currentPlayer?.balance ?? 0);
    return `₹${bal.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }, [currentPlayer]);

  // Player's deposit history filtered
  const userDeposits = useMemo(() => {
    if (!currentPlayer?.id) return deposits;
    return deposits.filter(d => 
      d.userId === currentPlayer.id || d.playerId === currentPlayer.id
    ).sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
  }, [deposits, currentPlayer]);

  // Strict validation of provider checkout URL
  const isValidCheckoutUrl = (urlStr: string) => {
    if (!urlStr || typeof urlStr !== 'string') return false;
    const trimmed = urlStr.trim();
    if (!trimmed.startsWith('https://')) return false;
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== 'https:') return false;
      const host = parsed.hostname.toLowerCase();
      if (host === 'localhost' || host === '127.0.0.1' || host.endsWith('.local')) return false;
      if (typeof window !== 'undefined') {
        const currentHost = window.location.hostname.toLowerCase();
        if (host === currentHost && (parsed.pathname === '/payment' || parsed.pathname === '/deposit')) {
          return false;
        }
      }
      if (parsed.searchParams.get('demo') === 'true') return false;
      return true;
    } catch {
      return false;
    }
  };

  // Direct API Fetch Helper for payment creation (no automatic retry loop on payment orders)
  const createDepositOrder = async (payload: {
    amount: number;
    currency: string;
    network?: string;
    asset?: string;
    provider: 'sunpay' | 'nowpayments';
    idempotencyKey: string;
  }, idToken: string): Promise<any> => {
    try {
      const response = await fetch('/api/create-deposit', {
        method: 'POST',
        headers: { 
          'Content-Type': 'application/json',
          'Accept': 'application/json',
          'Authorization': `Bearer ${idToken}`,
          'Idempotency-Key': payload.idempotencyKey
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(15000)
      });

      const resText = await response.text();
      let data: any = null;

      if (resText && resText.trim().length > 0) {
        try {
          data = JSON.parse(resText);
        } catch {
          // Not JSON
        }
      }

      if (data && typeof data === 'object') {
        let cleanError = typeof data.error === 'string' ? data.error : (typeof data.message === 'string' ? data.message : '');
        if (cleanError && (
          cleanError.includes('<') ||
          cleanError.includes(':root') ||
          cleanError.includes('Starting Server') ||
          cleanError.includes('color-scheme')
        )) {
          cleanError = "Payment gateway service is currently busy. Please try again in a few moments or use Crypto Option.";
        }

        if (response.status === 401) {
          throw new Error(cleanError || "Authentication session expired. Please sign in again.");
        }
        if (response.status === 429) {
          throw new Error(cleanError || "A deposit request is already being processed. Please wait a moment.");
        }
        if (!response.ok || data.success === false) {
          throw new Error(cleanError || `Payment order creation failed (HTTP ${response.status}).`);
        }

        return data;
      }

      throw new Error(`Payment gateway error (HTTP ${response.status}).`);
    } catch (err: any) {
      if (err.name === 'TimeoutError' || err.name === 'AbortError') {
        throw new Error("Payment request timed out. Please check your connection and try again.");
      } else if (err.name === 'TypeError' || err.message?.toLowerCase().includes('failed to fetch')) {
        throw new Error("Unable to connect to the payment server. Please check your network connection and try again.");
      }
      throw err;
    }
  };

  const handlePayWithUpi = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();

    const numAmt = Number(upiAmount);
    if (!upiAmount || isNaN(numAmt) || numAmt < 100) {
      showToast("Minimum deposit amount is ₹100.", "error");
      return;
    }
    if (numAmt > 100000) {
      showToast("Maximum deposit amount per transaction is ₹1,00,000.", "error");
      return;
    }

    let idToken = '';
    try {
      if (auth.currentUser) {
        idToken = await auth.currentUser.getIdToken(true);
      }
    } catch (tokenErr) {
      try {
        if (auth.currentUser) {
          idToken = await auth.currentUser.getIdToken();
        }
      } catch (fallbackErr) {
        console.warn("Could not retrieve auth token:", fallbackErr);
      }
    }

    if (!idToken) {
      showToast("Please sign in to your account to initiate a deposit.", "error");
      return;
    }

    setIsSubmitting(true);
    playSound('CLICK');

    // Stable idempotency key: generate once per interaction session
    if (!activeIdempotencyKeyRef.current) {
      activeIdempotencyKeyRef.current = `idem_upi_${auth.currentUser?.uid || 'user'}_${numAmt}_${Date.now()}`;
    }
    const idempotencyKey = activeIdempotencyKeyRef.current;

    try {
      const data = await createDepositOrder({
        amount: numAmt,
        currency: 'INR',
        network: 'UPI',
        provider: 'sunpay',
        idempotencyKey
      }, idToken);

      // Phase 14 & 15: Validate data.success === true, valid HTTPS checkout_url, and no gateway error state
      const checkout_url = data?.checkout_url;
      const hasErrorState = Boolean(data?.error || data?.errorCode);

      if (data?.success === true && checkout_url && isValidCheckoutUrl(checkout_url) && !hasErrorState) {
        activeIdempotencyKeyRef.current = null;
        showToast("Redirecting to payment page...", "success");
        console.log("[UPI Deposit] Redirecting to checkout URL:", checkout_url);

        window.location.href = checkout_url;
        return;
      } else {
        console.error("[UPI Deposit] Order creation failed or returned invalid checkout URL. Response:", data);
        const errMsg = data?.error || "Payment gateway failed to return a valid checkout session.";
        throw new Error(errMsg);
      }
    } catch (err: any) {
      let errMsg = err.message || "Unable to initiate UPI payment. Please try again.";
      if (errMsg.includes('<') || errMsg.includes(':root') || errMsg.includes('Starting Server') || errMsg.includes('color-scheme')) {
        errMsg = "UPI payment gateway is currently busy or initializing. Please try again in a moment or use Crypto Option.";
      }
      showToast(errMsg, "error");
      setIsSubmitting(false);
    }
  };

  // Initiate NOWPayments Crypto Payment Order (USDT TRC20)
  const handlePayWithCrypto = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();

    const numAmt = Number(cryptoAmount);
    if (!cryptoAmount || isNaN(numAmt) || numAmt <= 0) {
      showToast("Deposit amount must be greater than $0 USD.", "error");
      return;
    }
    if (numAmt < 5) {
      showToast("Minimum crypto deposit amount is $5 USD.", "error");
      return;
    }
    if (numAmt > 50000) {
      showToast("Maximum crypto deposit amount per transaction is $50,000 USD.", "error");
      return;
    }

    let idToken = '';
    try {
      if (auth.currentUser) {
        idToken = await auth.currentUser.getIdToken(true);
      }
    } catch (tokenErr) {
      try {
        if (auth.currentUser) {
          idToken = await auth.currentUser.getIdToken();
        }
      } catch (fallbackErr) {
        console.warn("Could not retrieve auth token:", fallbackErr);
      }
    }

    if (!idToken) {
      showToast("Please sign in to your account to initiate a deposit.", "error");
      return;
    }

    setIsSubmitting(true);
    playSound('CLICK');

    const idempotencyKey = `idem_crypto_${auth.currentUser?.uid || 'user'}_${numAmt}_${Date.now()}`;

    try {
      const data = await createDepositOrder({
        amount: numAmt,
        currency: 'USD',
        asset: 'USDT',
        network: 'TRC20',
        provider: 'nowpayments',
        idempotencyKey
      }, idToken);

      console.log("[Crypto Deposit Response]", data);

      const redirectUrl = data?.checkout_url || data?.checkoutUrl || data?.paymentUrl || data?.payment_url || data?.invoice_url;
      const hasCryptoError = Boolean(data?.error || data?.errorCode);

      if (data?.success === true && redirectUrl && isValidCheckoutUrl(redirectUrl) && !hasCryptoError) {
        showToast("Redirecting to payment page...", "success");
        console.log("[Crypto Deposit] Redirecting to checkout URL:", redirectUrl);

        window.location.href = redirectUrl;
        return;
      } else {
        console.error("[Crypto Deposit] Order creation failed or returned invalid checkout URL. Raw response:", data);
        const errMsg = data?.error || data?.message || "Payment provider failed to return a valid checkout URL.";
        throw new Error(errMsg);
      }
    } catch (err: any) {
      let errMsg = err.message || "Unable to initiate crypto payment. Please try again.";
      if (errMsg.includes('<') || errMsg.includes(':root') || errMsg.includes('Starting Server') || errMsg.includes('color-scheme')) {
        errMsg = "Crypto payment gateway is currently busy or initializing. Please try again in a moment.";
      }
      showToast(errMsg, "error");
      setIsSubmitting(false);
    }
  };

  return (
    <div id="redesigned-deposit-view" className="w-full max-w-7xl mx-auto space-y-6 pb-12 px-3 sm:px-6">
      
      {/* TOAST OVERLAY */}
      <div className="fixed top-5 right-5 z-50 flex flex-col gap-2 max-w-md w-full pointer-events-none">
        <AnimatePresence>
          {toasts.map(t => (
            <motion.div
              key={t.id}
              initial={{ opacity: 0, x: 20, scale: 0.95 }}
              animate={{ opacity: 1, x: 0, scale: 1 }}
              exit={{ opacity: 0, x: 20, scale: 0.95 }}
              className={`pointer-events-auto p-4 rounded-xl border shadow-2xl flex items-center gap-3 text-white ${
                t.type === 'success' 
                  ? 'bg-emerald-950/90 border-emerald-500/40 text-emerald-200' 
                  : t.type === 'error'
                  ? 'bg-rose-950/90 border-rose-500/40 text-rose-200'
                  : 'bg-slate-900/90 border-slate-700 text-slate-200'
              }`}
            >
              {t.type === 'success' ? (
                <CheckCircle className="w-5 h-5 shrink-0 text-emerald-400" />
              ) : t.type === 'error' ? (
                <ShieldAlert className="w-5 h-5 shrink-0 text-rose-400" />
              ) : (
                <Info className="w-5 h-5 shrink-0 text-blue-400" />
              )}
              <span className="text-xs font-sans font-bold leading-normal">{t.message}</span>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>

      {/* HEADER SECTION */}
      <div id="deposit-header-section" className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-[rgba(80,255,130,0.14)]">
        <div className="space-y-1.5">
          <button
            type="button"
            onClick={() => { playSound('CLICK'); onBack(); }}
            className="matrix-btn-secondary flex items-center gap-2 text-xs font-mono font-black uppercase tracking-wider px-3.5 py-2 rounded-xl transition-all cursor-pointer mb-2"
          >
            <ArrowLeft className="w-4 h-4 text-[#39FF79]" />
            Wallet Overview
          </button>
          
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 bg-[#0E1B14] border border-[rgba(57,255,121,0.3)] text-[#39FF79] rounded-xl flex items-center justify-center shadow-lg">
              <ArrowUpRight className="w-5.5 h-5.5" />
            </div>
            <div>
              <h1 className="text-xl sm:text-2xl font-display font-black text-[#ECFDF1] uppercase tracking-wider">
                Deposit Funds
              </h1>
              <p className="text-xs text-[#84A38D]">
                Instant UPI & Crypto Payment Gateways
              </p>
            </div>
          </div>
        </div>

        {/* Balance Widget */}
        <div className="matrix-surface px-5 py-3 rounded-2xl flex items-center gap-4 self-start sm:self-auto">
          <div className="space-y-0.5">
            <span className="text-[8px] font-bold text-[#708D79] uppercase tracking-widest font-mono block">Current Wallet Balance</span>
            <span className="text-base font-mono font-black text-[#39FF79] tracking-tight tabular-nums">
              {availableBalanceFormatted}
            </span>
          </div>
          <div className="w-8 h-8 rounded-full bg-[#0E1B14] flex items-center justify-center text-[#39FF79] border border-[rgba(57,255,121,0.28)]">
            <Wallet className="w-4 h-4" />
          </div>
        </div>
      </div>

      {/* MAIN CONTAINER */}
      <div id="deposit-grid-layout" className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start w-full">
        
        {/* LEFT COLUMN: PAYMENT METHOD SELECTOR & FORM */}
        <div id="deposit-left-column" className="lg:col-span-8 space-y-6 w-full">
          
          {/* DEPOSIT METHOD TABS (UPI OR CRYPTO) */}
          <div className="grid grid-cols-2 gap-3 bg-[#050C08] p-1.5 rounded-2xl border border-[rgba(80,255,130,0.16)]">
            <button
              type="button"
              onClick={() => { setActiveMethod('upi'); playSound('CLICK'); }}
              className={`py-3.5 px-4 rounded-xl flex items-center justify-center gap-2.5 transition-all cursor-pointer font-mono font-black text-xs uppercase tracking-wider ${
                activeMethod === 'upi'
                  ? 'matrix-btn-primary text-[#030805]'
                  : 'text-[#84A38D] hover:text-[#ECFDF1] hover:bg-[#0E1B14]'
              }`}
            >
              <Smartphone className="w-4 h-4" />
              <span>UPI Option</span>
            </button>

            <button
              type="button"
              onClick={() => { setActiveMethod('crypto'); playSound('CLICK'); }}
              className={`py-3.5 px-4 rounded-xl flex items-center justify-center gap-2.5 transition-all cursor-pointer font-mono font-black text-xs uppercase tracking-wider ${
                activeMethod === 'crypto'
                  ? 'matrix-btn-primary text-[#030805]'
                  : 'text-[#84A38D] hover:text-[#ECFDF1] hover:bg-[#0E1B14]'
              }`}
            >
              <Coins className="w-4 h-4" />
              <span>Crypto Option (TRC20)</span>
            </button>
          </div>

          {/* UPI FORM */}
          {activeMethod === 'upi' && (
            <form onSubmit={handlePayWithUpi} className="matrix-surface-elevated matrix-micro-grid rounded-2xl p-6 sm:p-7 space-y-6 relative overflow-hidden">
              <div className="absolute top-0 inset-x-0 h-[1px] bg-gradient-to-r from-transparent via-[#39FF79]/45 to-transparent pointer-events-none" />
              
              {/* Header / Gateway Badge */}
              <div className="flex items-center justify-between pb-4 border-b border-[rgba(80,255,130,0.12)]">
                <div>
                  <span className="text-[9px] font-bold text-[#39FF79] uppercase tracking-widest font-mono block">INSTANT UPI GATEWAY</span>
                  <h3 className="text-lg font-display font-black text-[#ECFDF1] tracking-tight flex items-center gap-2">
                    <Smartphone className="w-5 h-5 text-[#39FF79]" />
                    UPI Deposit
                  </h3>
                </div>
                <span className="text-[9px] font-mono font-black text-[#8BFFAA] bg-[#050C08] px-3 py-1 rounded-full border border-[rgba(57,255,121,0.28)] uppercase flex items-center gap-1.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#39FF79]" />
                  ACTIVE GATEWAY
                </span>
              </div>

              {/* Presets Grid */}
              <div className="space-y-2.5">
                <label className="block text-[10px] font-black text-[#84A38D] uppercase tracking-widest font-mono">
                  Select Deposit Amount (INR)
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 tabular-nums">
                  {upiPresets.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => { setUpiAmount(String(preset)); playSound('CLICK'); }}
                      className={`py-3 px-2 rounded-xl text-xs font-mono font-black border transition-all cursor-pointer ${
                        Number(upiAmount) === preset
                          ? 'bg-[#39FF79] text-[#030805] border-[#8BFFAA] shadow-md shadow-[#39FF79]/20 scale-[1.02]'
                          : 'bg-[#050C08]/85 hover:bg-[#0E1B14] text-[#B6D4BE] border-[rgba(80,255,130,0.16)]'
                      }`}
                    >
                      ₹{preset.toLocaleString('en-IN')}
                    </button>
                  ))}
                </div>
              </div>

              {/* Amount Input Field */}
              <div className="space-y-2">
                <label className="block text-[10px] font-black text-[#84A38D] uppercase tracking-widest font-mono">
                  Custom Amount (₹100 - ₹1,00,000)
                </label>
                <div className="relative">
                  <span className="absolute left-4 top-1/2 -translate-y-1/2 font-mono font-black text-[#39FF79] text-xl">
                    ₹
                  </span>
                  <input
                    type="number"
                    min="100"
                    max="100000"
                    placeholder="Enter amount (e.g. 500)"
                    value={upiAmount}
                    onChange={(e) => setUpiAmount(e.target.value)}
                    className="matrix-input w-full rounded-xl pl-10 pr-4 py-3.5 text-xl font-mono font-black tabular-nums"
                  />
                </div>
              </div>

              {/* Info / Instructions Box */}
              <div className="bg-[#050C08]/85 border border-[rgba(80,255,130,0.14)] rounded-xl p-4 text-xs font-mono text-[#84A38D] space-y-1.5">
                <div className="flex items-center gap-2 text-[#ECFDF1] font-bold">
                  <ShieldCheck className="w-4 h-4 text-[#39FF79] shrink-0" />
                  How UPI Checkout Works:
                </div>
                <ul className="list-disc list-inside space-y-1 text-[11px] text-[#84A38D]">
                  <li>Clicking PAY will open the official UPI checkout page.</li>
                  <li>Complete your payment using UPI, NetBanking, or QR code.</li>
                  <li>Your wallet balance will be credited automatically once confirmed.</li>
                </ul>
              </div>

              {/* Submit / PAY Button */}
              <button
                type="submit"
                disabled={isSubmitting}
                className="matrix-btn-primary w-full py-4 rounded-xl font-mono text-sm font-black uppercase tracking-wider transition-all cursor-pointer flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed tabular-nums"
              >
                {isSubmitting ? (
                  <>
                    <RefreshCw className="w-5 h-5 animate-spin text-[#030805]" />
                    Generating UPI Order...
                  </>
                ) : (
                  <>
                    <ExternalLink className="w-5 h-5" />
                    PAY ₹{Number(upiAmount || 0).toLocaleString('en-IN')} NOW
                  </>
                )}
              </button>

            </form>
          )}

          {/* CRYPTO FORM (TRC20 GATEWAY) */}
          {activeMethod === 'crypto' && (
            <form onSubmit={handlePayWithCrypto} className="matrix-surface-elevated matrix-micro-grid rounded-2xl p-6 sm:p-7 space-y-6 relative overflow-hidden">
              <div className="absolute top-0 inset-x-0 h-[1px] bg-gradient-to-r from-transparent via-[#39FF79]/45 to-transparent pointer-events-none" />
              
              {/* Header / Gateway Badge */}
              <div className="flex items-center justify-between pb-4 border-b border-[rgba(80,255,130,0.12)]">
                <div>
                  <span className="text-[9px] font-bold text-[#39FF79] uppercase tracking-widest font-mono block">CRYPTO PAYMENT GATEWAY</span>
                  <h3 className="text-lg font-display font-black text-[#ECFDF1] tracking-tight flex items-center gap-2">
                    <Coins className="w-5 h-5 text-[#39FF79]" />
                    Crypto Deposit (TRC20)
                  </h3>
                </div>
                <span className="text-[9px] font-mono font-black text-[#8BFFAA] bg-[#050C08] px-3 py-1 rounded-full border border-[rgba(57,255,121,0.28)] uppercase flex items-center gap-1.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#39FF79]" />
                  TRC20 NETWORK ACTIVE
                </span>
              </div>

              {/* Selected Crypto Option Badge */}
              <div className="bg-[#050C08] border border-[rgba(57,255,121,0.3)] rounded-xl p-4 flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-[#0E1B14] border border-[rgba(57,255,121,0.28)] text-[#39FF79] flex items-center justify-center font-mono font-black text-sm">
                    TRC20
                  </div>
                  <div>
                    <h4 className="text-sm font-mono font-black text-[#ECFDF1]">USDT (TRC20 Network)</h4>
                    <p className="text-[11px] text-[#84A38D] font-mono">TRON Network • Fast & Low Fees</p>
                  </div>
                </div>
                <span className="text-[10px] font-mono font-bold bg-[#0E1B14] text-[#8BFFAA] px-2.5 py-1 rounded-lg border border-[rgba(57,255,121,0.32)] uppercase">
                  Selected
                </span>
              </div>

              {/* Presets Grid in USD */}
              <div className="space-y-2.5">
                <label className="block text-[10px] font-black text-[#84A38D] uppercase tracking-widest font-mono">
                  Select Deposit Amount (USD $)
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 tabular-nums">
                  {cryptoPresets.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => { setCryptoAmount(String(preset)); playSound('CLICK'); }}
                      className={`py-3 px-2 rounded-xl text-xs font-mono font-black border transition-all cursor-pointer ${
                        Number(cryptoAmount) === preset
                          ? 'bg-[#39FF79] text-[#030805] border-[#8BFFAA] shadow-md shadow-[#39FF79]/20 scale-[1.02]'
                          : 'bg-[#050C08]/85 hover:bg-[#0E1B14] text-[#B6D4BE] border-[rgba(80,255,130,0.16)]'
                      }`}
                    >
                      ${preset.toLocaleString('en-US')}
                    </button>
                  ))}
                </div>
              </div>

              {/* Amount Input Field in USD */}
              <div className="space-y-2">
                <label className="block text-[10px] font-black text-[#84A38D] uppercase tracking-widest font-mono">
                  Custom Amount ($5 - $50,000 USD)
                </label>
                <div className="relative">
                  <span className="absolute left-4 top-1/2 -translate-y-1/2 font-mono font-black text-[#39FF79] text-xl">
                    $
                  </span>
                  <input
                    type="number"
                    min="5"
                    max="50000"
                    placeholder="Enter amount in USD (e.g. 50)"
                    value={cryptoAmount}
                    onChange={(e) => setCryptoAmount(e.target.value)}
                    className="matrix-input w-full rounded-xl pl-10 pr-4 py-3.5 text-xl font-mono font-black tabular-nums"
                  />
                </div>
              </div>

              {/* Info / Instructions Box */}
              <div className="bg-[#050C08]/85 border border-[rgba(80,255,130,0.14)] rounded-xl p-4 text-xs font-mono text-[#84A38D] space-y-1.5">
                <div className="flex items-center gap-2 text-[#ECFDF1] font-bold">
                  <ShieldCheck className="w-4 h-4 text-[#39FF79] shrink-0" />
                  How Crypto Checkout Works:
                </div>
                <ul className="list-disc list-inside space-y-1 text-[11px] text-[#84A38D]">
                  <li>Clicking PROCEED will open the secure crypto payment page.</li>
                  <li>Send exact USDT amount on TRC20 (TRON) network.</li>
                  <li>Your balance will be credited instantly after network verification.</li>
                </ul>
              </div>

              {/* Submit / PROCEED Button */}
              <button
                type="submit"
                disabled={isSubmitting}
                className="matrix-btn-primary w-full py-4 rounded-xl font-mono text-sm font-black uppercase tracking-wider transition-all cursor-pointer flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed tabular-nums"
              >
                {isSubmitting ? (
                  <>
                    <RefreshCw className="w-5 h-5 animate-spin text-[#030805]" />
                    Generating Crypto Order...
                  </>
                ) : (
                  <>
                    <ExternalLink className="w-5 h-5" />
                    PROCEED TO PAY (${Number(cryptoAmount || 0).toLocaleString('en-US')} USD)
                  </>
                )}
              </button>

            </form>
          )}

        </div>

        {/* RIGHT COLUMN: RECENT DEPOSIT TRANSACTIONS */}
        <div id="deposit-right-column" className="lg:col-span-4 space-y-6 w-full">
          
          <div className="matrix-surface rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-[rgba(80,255,130,0.12)]">
              <h3 className="text-xs font-mono font-black text-[#ECFDF1] uppercase tracking-wider flex items-center gap-2">
                <Clock className="w-4 h-4 text-[#39FF79]" />
                Recent Deposits ({userDeposits.length})
              </h3>
            </div>

            {userDeposits.length === 0 ? (
              <div className="py-8 text-center space-y-2">
                <ShieldCheck className="w-8 h-8 text-[#55705D] mx-auto" />
                <p className="text-xs font-mono text-[#708D79]">No deposit history recorded.</p>
              </div>
            ) : (
              <div className="space-y-2.5 max-h-[420px] overflow-y-auto pr-1 custom-scrollbar">
                {userDeposits.map((dep, idx) => (
                  <div
                    key={dep.id || dep.depositId || `dep-${idx}`}
                    onClick={() => setSelectedTxForModal(dep)}
                    className="p-3 bg-[#050C08] border border-[rgba(80,255,130,0.14)] hover:border-[rgba(57,255,121,0.35)] rounded-xl flex items-center justify-between gap-3 transition-all cursor-pointer"
                  >
                    <div className="space-y-0.5 min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-[9px] font-mono font-black uppercase px-1.5 py-0.5 rounded bg-[#0E1B14] text-[#39FF79] border border-[rgba(57,255,121,0.22)]">
                          {dep.provider === 'nowpayments' ? 'Crypto' : 'UPI'}
                        </span>
                        <span className="text-[10px] text-[#708D79] font-mono">
                          {new Date(dep.timestamp || Date.now()).toLocaleDateString()}
                        </span>
                      </div>
                      <p className="text-xs font-mono font-bold text-[#ECFDF1] truncate tabular-nums">
                        {dep.currency === 'USD' ? '$' : '₹'}{dep.amount.toLocaleString(dep.currency === 'USD' ? 'en-US' : 'en-IN')}
                      </p>
                    </div>

                    <span className={`text-[9px] font-mono font-black uppercase px-2 py-1 rounded ${
                      dep.status === 'completed' || dep.status === 'confirmed'
                        ? 'bg-[#39FF79]/10 text-[#39FF79] border border-[rgba(57,255,121,0.28)]'
                        : dep.status === 'rejected' || dep.status === 'failed'
                        ? 'bg-rose-500/10 text-rose-400 border border-rose-500/25'
                        : 'bg-amber-500/10 text-amber-400 border border-amber-500/25'
                    }`}>
                      {dep.status}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Security Guarantee Box */}
          <div className="matrix-surface rounded-2xl p-5 space-y-3">
            <div className="flex items-center gap-2 text-[#39FF79] text-xs font-mono font-bold">
              <ShieldCheck className="w-4 h-4" />
              Secure Payment Infrastructure
            </div>
            <p className="text-[11px] text-[#84A38D] leading-relaxed">
              All transactions are encrypted and processed through verified payment checkout infrastructure with real-time automated ledger synchronization.
            </p>
          </div>

        </div>

      </div>

      {/* TRANSACTION DETAILS MODAL */}
      <AnimatePresence>
        {selectedTxForModal && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-[#030805]/85 backdrop-blur-md flex items-center justify-center p-4"
            onClick={() => setSelectedTxForModal(null)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="matrix-surface-elevated p-6 rounded-3xl max-w-md w-full space-y-5 shadow-2xl relative overflow-hidden"
            >
              <div className="absolute top-0 inset-x-0 h-[1px] bg-gradient-to-r from-transparent via-[#39FF79]/50 to-transparent pointer-events-none" />
              <div className="flex items-center justify-between pb-3 border-b border-[rgba(80,255,130,0.14)]">
                <h3 className="font-mono font-bold text-sm text-[#ECFDF1]">Deposit Transaction Details</h3>
                <button
                  type="button"
                  onClick={() => setSelectedTxForModal(null)}
                  className="p-1 hover:bg-[#0E1B14] rounded-lg text-[#84A38D] hover:text-[#ECFDF1]"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="space-y-3 font-mono text-xs tabular-nums">
                <div className="flex justify-between py-1 border-b border-[rgba(80,255,130,0.08)]">
                  <span className="text-[#708D79]">Deposit ID:</span>
                  <span className="text-[#ECFDF1] font-bold">{selectedTxForModal.id || selectedTxForModal.depositId}</span>
                </div>
                <div className="flex justify-between py-1 border-b border-[rgba(80,255,130,0.08)]">
                  <span className="text-[#708D79]">Provider:</span>
                  <span className="text-[#39FF79] font-bold">
                    {selectedTxForModal.provider === 'nowpayments' ? 'Crypto Gateway' : 'UPI Gateway'}
                  </span>
                </div>
                <div className="flex justify-between py-1 border-b border-[rgba(80,255,130,0.08)]">
                  <span className="text-[#708D79]">Amount:</span>
                  <span className="text-[#ECFDF1] font-bold">
                    {selectedTxForModal.currency === 'USD' ? '$' : '₹'}{selectedTxForModal.amount.toLocaleString(selectedTxForModal.currency === 'USD' ? 'en-US' : 'en-IN')}
                  </span>
                </div>
                <div className="flex justify-between py-1 border-b border-[rgba(80,255,130,0.08)]">
                  <span className="text-[#708D79]">Status:</span>
                  <span className="text-[#8BFFAA] font-bold uppercase">{selectedTxForModal.status}</span>
                </div>
                <div className="space-y-1 pt-1">
                  <span className="text-[#708D79] block">Description:</span>
                  <p className="bg-[#050C08] p-2.5 rounded-lg border border-[rgba(80,255,130,0.14)] text-[11px] text-[#B6D4BE] break-all leading-relaxed">
                    {selectedTxForModal.details || `Deposit Order: ${selectedTxForModal.currency === 'USD' ? '$' : '₹'}${selectedTxForModal.amount}`}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setSelectedTxForModal(null)}
                className="matrix-btn-secondary w-full py-3 rounded-xl font-mono text-xs font-bold transition-all cursor-pointer"
              >
                Close Details
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

    </div>
  );
});
