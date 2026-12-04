import React, { ReactNode } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { 
  X, 
  Wallet, 
  ArrowUpRight, 
  ArrowDownLeft, 
  RefreshCw, 
  CheckCircle2, 
  Clock, 
  XCircle, 
  Copy, 
  ExternalLink,
  ShieldCheck,
  Zap,
  Coins
} from 'lucide-react';

// ==========================================
// 1. GLASS CARD COMPONENT
// ==========================================
export interface GlassCardProps {
  children: ReactNode;
  variant?: 'default' | 'neon' | 'gold' | 'emerald' | 'crimson' | 'purple' | 'interactive';
  className?: string;
  onClick?: () => void;
  hoverEffect?: boolean;
  glowColor?: string;
}

export const GlassCard: React.FC<GlassCardProps> = ({
  children,
  variant = 'default',
  className = '',
  onClick,
  hoverEffect = true,
}) => {
  const variantStyles = {
    default: 'bg-[#07110B]/85 border-[rgba(80,255,130,0.16)] shadow-[0_12px_36px_rgba(0,0,0,0.55)]',
    neon: 'bg-[#07110B]/90 border-[rgba(57,255,121,0.32)] shadow-[0_0_28px_rgba(57,255,121,0.14)]',
    gold: 'bg-[#120f06]/85 border-amber-500/30 shadow-[0_0_25px_rgba(255,183,0,0.15)]',
    emerald: 'bg-[#07110B]/90 border-[rgba(57,255,121,0.35)] shadow-[0_0_25px_rgba(57,255,121,0.15)]',
    crimson: 'bg-[#120408]/85 border-rose-500/30 shadow-[0_0_25px_rgba(244,63,94,0.15)]',
    purple: 'bg-[#0e0719]/85 border-purple-500/30 shadow-[0_0_25px_rgba(168,85,247,0.15)]',
    interactive: 'bg-[#07110B]/90 border-[rgba(80,255,130,0.18)] hover:border-[rgba(57,255,121,0.5)] hover:shadow-[0_0_28px_rgba(57,255,121,0.18)] hover:-translate-y-1',
  };

  return (
    <motion.div
      whileHover={hoverEffect && onClick ? { scale: 1.01, y: -2 } : undefined}
      whileTap={onClick ? { scale: 0.98 } : undefined}
      onClick={onClick}
      className={`
        relative rounded-2xl border backdrop-blur-xl p-5 transition-all duration-300
        overflow-hidden group ${onClick ? 'cursor-pointer' : ''}
        ${variantStyles[variant]} ${className}
      `}
    >
      {/* Light Reflection Sweep Effect */}
      <div className="absolute inset-0 bg-gradient-to-tr from-transparent via-white/[0.04] to-transparent pointer-events-none" />
      {/* Top Border Specular Highlight */}
      <div className="absolute top-0 left-0 right-0 h-[1px] bg-gradient-to-r from-transparent via-white/20 to-transparent pointer-events-none" />
      
      <div className="relative z-10">{children}</div>
    </motion.div>
  );
};

// ==========================================
// 2. NEON BUTTON COMPONENT
// ==========================================
export interface NeonButtonProps {
  children: ReactNode;
  variant?: 'cyan' | 'emerald' | 'gold' | 'crimson' | 'purple' | 'ghost';
  size?: 'sm' | 'md' | 'lg';
  isLoading?: boolean;
  disabled?: boolean;
  onClick?: (e: React.MouseEvent<HTMLButtonElement>) => void;
  className?: string;
  type?: 'button' | 'submit' | 'reset';
  fullWidth?: boolean;
  icon?: ReactNode;
}

export const NeonButton: React.FC<NeonButtonProps> = ({
  children,
  variant = 'cyan',
  size = 'md',
  isLoading = false,
  disabled = false,
  onClick,
  className = '',
  type = 'button',
  fullWidth = false,
  icon,
}) => {
  const sizeStyles = {
    sm: 'px-3 py-1.5 text-xs rounded-xl gap-1.5',
    md: 'px-5 py-3 text-sm rounded-xl gap-2 font-bold tracking-wide',
    lg: 'px-7 py-4 text-base rounded-2xl gap-2.5 font-extrabold tracking-wider',
  };

  const variantStyles = {
    cyan: 'bg-gradient-to-r from-cyan-500 via-teal-400 to-cyan-500 text-slate-950 font-black shadow-[0_0_20px_rgba(0,240,255,0.4)] hover:shadow-[0_0_30px_rgba(0,240,255,0.7)] hover:brightness-110 border border-cyan-300/50',
    emerald: 'bg-gradient-to-r from-[#39FF79] via-[#5BFF8F] to-[#39FF79] text-[#030805] font-black shadow-[0_0_20px_rgba(57,255,121,0.35)] hover:shadow-[0_0_30px_rgba(57,255,121,0.55)] hover:brightness-105 border border-[#8BFFAA]/50',
    gold: 'bg-gradient-to-r from-amber-400 via-yellow-300 to-amber-500 text-slate-950 font-black shadow-[0_0_20px_rgba(255,183,0,0.4)] hover:shadow-[0_0_30px_rgba(255,183,0,0.7)] hover:brightness-110 border border-amber-200/50',
    crimson: 'bg-gradient-to-r from-rose-600 via-red-500 to-rose-600 text-white font-black shadow-[0_0_20px_rgba(244,63,94,0.4)] hover:shadow-[0_0_30px_rgba(244,63,94,0.7)] hover:brightness-110 border border-rose-300/50',
    purple: 'bg-gradient-to-r from-purple-600 via-fuchsia-500 to-purple-600 text-white font-black shadow-[0_0_20px_rgba(168,85,247,0.4)] hover:shadow-[0_0_30px_rgba(168,85,247,0.7)] hover:brightness-110 border border-purple-300/50',
    ghost: 'bg-[#050C08]/85 hover:bg-[#0E1B14] text-[#ECFDF1] border border-[rgba(80,255,130,0.2)] backdrop-blur-md shadow-lg hover:border-[rgba(57,255,121,0.45)]',
  };

  return (
    <motion.button
      whileHover={disabled || isLoading ? undefined : { scale: 1.02, y: -1 }}
      whileTap={disabled || isLoading ? undefined : { scale: 0.96 }}
      transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
      type={type}
      disabled={disabled || isLoading}
      onClick={onClick}
      className={`
        relative inline-flex items-center justify-center font-display uppercase transition-all duration-300
        select-none overflow-hidden cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed disabled:transform-none
        ${sizeStyles[size]} ${variantStyles[variant]} ${fullWidth ? 'w-full' : ''} ${className}
      `}
    >
      {/* Shimmer overlay */}
      <span className="absolute inset-0 bg-gradient-to-r from-transparent via-white/30 to-transparent -translate-x-full hover:translate-x-full transition-transform duration-700 pointer-events-none" />

      {isLoading ? (
        <RefreshCw className="w-4 h-4 animate-spin text-current" />
      ) : (
        icon
      )}
      <span>{children}</span>
    </motion.button>
  );
};

// ==========================================
// 3. ANIMATED MODAL COMPONENT
// ==========================================
export interface AnimatedModalProps {
  isOpen: boolean;
  onClose: () => void;
  title?: string;
  subtitle?: string;
  children: ReactNode;
  maxWidth?: 'sm' | 'md' | 'lg' | 'xl' | '2xl';
}

export const AnimatedModal: React.FC<AnimatedModalProps> = ({
  isOpen,
  onClose,
  title,
  subtitle,
  children,
  maxWidth = 'md',
}) => {
  const maxWidthClasses = {
    sm: 'max-w-sm',
    md: 'max-w-md',
    lg: 'max-w-lg',
    xl: 'max-w-xl',
    '2xl': 'max-w-2xl',
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 overflow-y-auto">
          {/* Backdrop */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.25 }}
            onClick={onClose}
            className="fixed inset-0 bg-black/80 backdrop-blur-xl"
          />

          {/* Modal Content */}
          <motion.div
            initial={{ opacity: 0, scale: 0.9, y: 15 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.9, y: 15 }}
            transition={{ type: 'spring', damping: 25, stiffness: 350 }}
            className={`
              relative w-full ${maxWidthClasses[maxWidth]} bg-[#07110B]/95 border border-[rgba(80,255,130,0.22)] 
              backdrop-blur-2xl rounded-3xl p-6 sm:p-7 shadow-[0_15px_50px_rgba(0,0,0,0.8)] 
              z-10 overflow-hidden my-auto
            `}
          >
            {/* Top Glowing Ambient Line */}
            <div className="absolute top-0 left-0 right-0 h-[1px] bg-gradient-to-r from-transparent via-[#39FF79]/60 to-transparent" />

            {/* Header */}
            {(title || onClose) && (
              <div className="flex items-start justify-between pb-4 mb-4 border-b border-[rgba(80,255,130,0.14)]">
                <div>
                  {title && (
                    <h3 className="text-xl font-display font-black text-[#ECFDF1] tracking-tight flex items-center gap-2">
                      {title}
                    </h3>
                  )}
                  {subtitle && (
                    <p className="text-xs font-mono text-[#84A38D] mt-0.5">{subtitle}</p>
                  )}
                </div>
                <button
                  onClick={onClose}
                  className="p-2 text-[#84A38D] hover:text-[#ECFDF1] hover:bg-[#0E1B14] rounded-xl transition-all cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            )}

            {/* Body */}
            <div>{children}</div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};

// ==========================================
// 4. WALLET CARD COMPONENT
// ==========================================
export interface WalletCardProps {
  balance: number;
  formattedBalance: string;
  currencySymbol: string;
  onDepositClick: () => void;
  onWithdrawClick: () => void;
  userName?: string;
}

export const WalletCard: React.FC<WalletCardProps> = ({
  balance,
  formattedBalance,
  currencySymbol,
  onDepositClick,
  onWithdrawClick,
  userName = 'Valued User',
}) => {
  return (
    <GlassCard variant="emerald" className="relative p-6 sm:p-8 bg-gradient-to-br from-[#07110B]/95 via-[#050C08]/95 to-[#0E1B14]/90 border border-[rgba(57,255,121,0.28)]">
      {/* Background Neon Ambient Orbs */}
      <div className="absolute -top-12 -right-12 w-48 h-48 bg-[#39FF79]/10 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute -bottom-12 -left-12 w-48 h-48 bg-[#39FF79]/10 rounded-full blur-3xl pointer-events-none" />

      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-6 relative z-10">
        <div>
          <div className="flex items-center gap-2 mb-2">
            <span className="p-1.5 rounded-lg bg-[#0E1B14] text-[#39FF79] border border-[rgba(57,255,121,0.3)]">
              <Wallet className="w-4 h-4" />
            </span>
            <span className="text-xs font-mono font-bold uppercase tracking-widest text-[#39FF79]">
              PORTFOLIO BALANCE
            </span>
          </div>

          <div className="flex items-baseline gap-2 tabular-nums">
            <span className="text-2xl sm:text-3xl font-black text-[#8BFFAA] font-mono">
              {currencySymbol}
            </span>
            <span className="text-4xl sm:text-5xl lg:text-6xl font-black font-mono tracking-tight text-[#ECFDF1]">
              {formattedBalance}
            </span>
          </div>

          <p className="text-xs font-mono text-[#84A38D] mt-2 flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-[#39FF79]" />
            <span>Account Holder: <strong className="text-[#ECFDF1]">{userName}</strong></span>
          </p>
        </div>

        {/* Action Buttons */}
        <div className="flex items-center gap-3 w-full sm:w-auto">
          <NeonButton
            variant="emerald"
            size="md"
            onClick={onDepositClick}
            icon={<ArrowUpRight className="w-5 h-5" />}
            className="flex-1 sm:flex-none"
          >
            DEPOSIT
          </NeonButton>

          <NeonButton
            variant="ghost"
            size="md"
            onClick={onWithdrawClick}
            icon={<ArrowDownLeft className="w-5 h-5 text-rose-400" />}
            className="flex-1 sm:flex-none hover:border-rose-500/50 hover:text-rose-400"
          >
            WITHDRAW
          </NeonButton>
        </div>
      </div>
    </GlassCard>
  );
};

// ==========================================
// 5. TRANSACTION CARD COMPONENT
// ==========================================
export interface TransactionCardProps {
  type: 'deposit' | 'withdrawal' | 'bet_win' | 'bet_loss' | 'bonus';
  amount: number;
  formattedAmount: string;
  status: 'completed' | 'pending' | 'failed' | 'rejected';
  dateStr: string;
  referenceId?: string;
}

export const TransactionCard: React.FC<TransactionCardProps> = ({
  type,
  amount,
  formattedAmount,
  status,
  dateStr,
  referenceId,
}) => {
  const isPositive = type === 'deposit' || type === 'bet_win' || type === 'bonus';

  const statusBadge = {
    completed: {
      bg: 'bg-[#39FF79]/15 border-[rgba(57,255,121,0.3)] text-[#39FF79]',
      icon: <CheckCircle2 className="w-3.5 h-3.5" />,
      label: 'COMPLETED',
    },
    pending: {
      bg: 'bg-amber-500/15 border-amber-500/30 text-amber-400',
      icon: <Clock className="w-3.5 h-3.5" />,
      label: 'PROCESSING',
    },
    failed: {
      bg: 'bg-rose-500/15 border-rose-500/30 text-rose-400',
      icon: <XCircle className="w-3.5 h-3.5" />,
      label: 'FAILED',
    },
    rejected: {
      bg: 'bg-rose-500/15 border-rose-500/30 text-rose-400',
      icon: <XCircle className="w-3.5 h-3.5" />,
      label: 'REJECTED',
    },
  }[status] || {
    bg: 'bg-slate-500/15 border-slate-500/30 text-slate-400',
    icon: <Clock className="w-3.5 h-3.5" />,
    label: status.toUpperCase(),
  };

  return (
    <GlassCard variant="default" className="hover:border-[rgba(57,255,121,0.3)] p-4 transition-all duration-300">
      <div className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <div className={`
            w-10 h-10 rounded-xl border flex items-center justify-center shrink-0
            ${isPositive ? 'bg-[#39FF79]/10 border-[rgba(57,255,121,0.3)] text-[#39FF79]' : 'bg-rose-500/10 border-rose-500/30 text-rose-400'}
          `}>
            {type === 'deposit' ? <ArrowUpRight className="w-5 h-5" /> : <ArrowDownLeft className="w-5 h-5" />}
          </div>

          <div className="min-w-0">
            <h4 className="text-sm font-bold text-[#ECFDF1] capitalize font-display tracking-tight truncate">
              {type.replace('_', ' ')}
            </h4>
            <p className="text-[11px] font-mono text-[#708D79] truncate">
              {dateStr} {referenceId ? `• ID: ${referenceId.slice(0, 10)}...` : ''}
            </p>
          </div>
        </div>

        <div className="text-right shrink-0 tabular-nums">
          <div className={`text-base font-mono font-bold ${isPositive ? 'text-[#39FF79]' : 'text-[#ECFDF1]'}`}>
            {isPositive ? '+' : '-'}{formattedAmount}
          </div>
          <span className={`inline-flex items-center gap-1 text-[9px] font-mono font-bold px-2 py-0.5 rounded-full border mt-1 ${statusBadge.bg}`}>
            {statusBadge.icon}
            {statusBadge.label}
          </span>
        </div>
      </div>
    </GlassCard>
  );
};

// ==========================================
// 6. DEPOSIT / WITHDRAW METHOD CARD
// ==========================================
export interface MethodCardProps {
  id: string;
  title: string;
  subtitle?: string;
  badge?: string;
  isSelected: boolean;
  onClick: () => void;
  icon?: ReactNode;
}

export const MethodCard: React.FC<MethodCardProps> = ({
  id,
  title,
  subtitle,
  badge,
  isSelected,
  onClick,
  icon,
}) => {
  return (
    <GlassCard
      variant={isSelected ? 'emerald' : 'default'}
      onClick={onClick}
      className={`
        p-4 transition-all duration-300 cursor-pointer border-2
        ${isSelected ? 'border-[#39FF79] bg-[#0E1B14]/70 shadow-[0_0_20px_rgba(57,255,121,0.16)]' : 'border-[rgba(80,255,130,0.16)] hover:border-[rgba(57,255,121,0.4)] bg-[#050C08]/75'}
      `}
    >
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className={`
            w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 transition-colors
            ${isSelected ? 'bg-[#39FF79]/15 border-[#39FF79] text-[#39FF79]' : 'bg-[#050C08] border-[rgba(80,255,130,0.16)] text-[#84A38D]'}
          `}>
            {icon || <Coins className="w-5 h-5" />}
          </div>
          <div>
            <h4 className="text-sm font-bold text-[#ECFDF1] font-display tracking-tight flex items-center gap-2">
              {title}
              {badge && (
                <span className="text-[9px] font-mono font-black uppercase px-2 py-0.5 rounded-full bg-[#0E1B14] border border-[rgba(57,255,121,0.35)] text-[#8BFFAA]">
                  {badge}
                </span>
              )}
            </h4>
            {subtitle && (
              <p className="text-xs font-mono text-[#708D79] mt-0.5">{subtitle}</p>
            )}
          </div>
        </div>

        <div className={`
          w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 transition-colors
          ${isSelected ? 'border-[#39FF79] bg-[#39FF79] text-[#030805]' : 'border-[#25442F] bg-transparent'}
        `}>
          {isSelected && <Zap className="w-3 h-3 fill-current" />}
        </div>
      </div>
    </GlassCard>
  );
};
