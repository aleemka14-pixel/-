import React from 'react';
import { Bell, Check, X } from 'lucide-react';
import type { MatrixNotification } from '../../types/matrix';

interface NotificationsDrawerProps {
  open: boolean;
  notifications: MatrixNotification[];
  onClose: () => void;
  onMarkAllRead: () => void;
}

export function NotificationsDrawer({
  open,
  notifications,
  onClose,
  onMarkAllRead,
}: NotificationsDrawerProps) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/70 backdrop-blur-sm" onClick={onClose}>
      <div
        className="w-full max-w-md matrix-glass border-y-0 border-r-0 border-l border-[rgba(80,255,130,0.2)] h-full flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="p-5 border-b border-[rgba(80,255,130,0.14)] flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <Bell size={16} className="text-[#39FF79]" />
            Notifications
          </div>
          <div className="flex items-center gap-3">
            {notifications.some((n) => !n.read) && (
              <button
                onClick={onMarkAllRead}
                className="text-xs text-[#39FF79] hover:underline inline-flex items-center gap-1 cursor-pointer"
              >
                <Check size={13} /> Mark all read
              </button>
            )}
            <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-[#174D2C]/50 text-[#A6B3AA] hover:text-white cursor-pointer transition-colors">
              <X size={16} />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-[rgba(80,255,130,0.1)]">
          {notifications.length === 0 ? (
            <div className="p-10 text-center text-xs text-[#8EA697]">
              You are all caught up. Order fills, market settlements, and security alerts will appear here.
            </div>
          ) : (
            notifications.map((n) => (
              <div key={n.id} className={`p-4 space-y-1 ${n.read ? 'opacity-70' : 'bg-[#0E1B14]/85'}`}>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-white">{n.title}</span>
                  <span className="text-[10px] font-mono text-[#8EA697] tabular-nums">
                    {new Date(n.timestamp).toLocaleTimeString()}
                  </span>
                </div>
                <p className="text-xs text-[#A6B3AA] leading-relaxed">{n.message}</p>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
