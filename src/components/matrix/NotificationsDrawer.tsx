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
    <div className="fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-sm" onClick={onClose}>
      <div
        className="w-full max-w-md bg-[#0a120d] border-l border-[#1d2d22] h-full flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="p-5 border-b border-[#1b2a20] flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-semibold text-[#eaf2ec]">
            <Bell size={16} className="text-[#a9ed86]" />
            Notifications
          </div>
          <div className="flex items-center gap-3">
            {notifications.some((n) => !n.read) && (
              <button
                onClick={onMarkAllRead}
                className="text-xs text-[#a9ed86] hover:underline inline-flex items-center gap-1 cursor-pointer"
              >
                <Check size={13} /> Mark all read
              </button>
            )}
            <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-[#16241b] text-[#8ea293] cursor-pointer">
              <X size={16} />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-[#17241b]">
          {notifications.length === 0 ? (
            <div className="p-10 text-center text-xs text-[#7c9082]">
              You are all caught up. Order fills, market settlements, and security alerts will appear here.
            </div>
          ) : (
            notifications.map((n) => (
              <div key={n.id} className={`p-4 space-y-1 ${n.read ? 'opacity-70' : 'bg-[#101c14]'}`}>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#eaf2ec]">{n.title}</span>
                  <span className="text-[10px] font-mono text-[#738779]">
                    {new Date(n.timestamp).toLocaleTimeString()}
                  </span>
                </div>
                <p className="text-xs text-[#91a596] leading-relaxed">{n.message}</p>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
