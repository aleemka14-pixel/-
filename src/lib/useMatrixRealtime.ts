import { useEffect, useRef, useState } from 'react';
import { getMatrixSessionToken } from './matrix-api';
import { supabaseClient } from './supabase';

export type RealtimeStatus = 'live' | 'reconnecting' | 'polling';

export interface RealtimeEvent {
  type: string;
  data: any;
  timestamp: number;
}

export function useMatrixRealtime({
  userId,
  marketId,
  onEvent,
  onPollFallback,
}: {
  userId?: string | null;
  marketId?: string | null;
  onEvent: (event: RealtimeEvent) => void;
  onPollFallback?: () => void;
}) {
  const [status, setStatus] = useState<RealtimeStatus>('reconnecting');
  const [lastUpdatedAt, setLastUpdatedAt] = useState<number>(Date.now());
  const onEventRef = useRef(onEvent);
  const onPollRef = useRef(onPollFallback);
  onEventRef.current = onEvent;
  onPollRef.current = onPollFallback;

  useEffect(() => {
    let ws: WebSocket | null = null;
    let reconnectTimer: number | null = null;
    let pollTimer: number | null = null;
    let pingTimer: number | null = null;
    let attempts = 0;
    let closedByCleanup = false;

    const startFallbackPolling = () => {
      if (pollTimer !== null) return;
      setStatus('polling');
      pollTimer = window.setInterval(() => {
        onPollRef.current?.();
        setLastUpdatedAt(Date.now());
      }, 15000);
    };

    const stopFallbackPolling = () => {
      if (pollTimer !== null) {
        clearInterval(pollTimer);
        pollTimer = null;
      }
    };

    const connect = () => {
      if (closedByCleanup) return;
      try {
        const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        const qs = new URLSearchParams();
        if (marketId) qs.set('marketId', marketId);
        const wsUrl = `${proto}//${window.location.host}/ws${qs.toString() ? `?${qs.toString()}` : ''}`;

        ws = new WebSocket(wsUrl);

        ws.onopen = async () => {
          attempts = 0;
          stopFallbackPolling();
          setStatus('live');
          setLastUpdatedAt(Date.now());

          if (userId && ws && ws.readyState === WebSocket.OPEN) {
            const token = getMatrixSessionToken() || (await supabaseClient.getFreshAccessToken().catch(() => null));
            if (token && ws.readyState === WebSocket.OPEN) {
              ws.send(JSON.stringify({ type: 'auth:authenticate', token }));
            }
          }

          if (pingTimer !== null) clearInterval(pingTimer);
          pingTimer = window.setInterval(() => {
            if (ws && ws.readyState === WebSocket.OPEN) {
              ws.send(JSON.stringify({ type: 'ping' }));
            }
          }, 25000);
        };

        ws.onmessage = (evt) => {
          try {
            const parsed = JSON.parse(evt.data);
            setLastUpdatedAt(Date.now());
            if (parsed.type && parsed.type !== 'pong' && parsed.type !== 'ws:connected') {
              onEventRef.current(parsed);
            }
          } catch {
            // ignore malformed frame
          }
        };

        ws.onerror = () => {
          // handled on close
        };

        ws.onclose = () => {
          if (pingTimer !== null) {
            clearInterval(pingTimer);
            pingTimer = null;
          }
          if (closedByCleanup) return;
          attempts += 1;
          if (attempts >= 3) {
            startFallbackPolling();
          } else {
            setStatus('reconnecting');
          }
          const delay = Math.min(20000, 1000 * Math.pow(2, Math.min(attempts, 4)));
          reconnectTimer = window.setTimeout(connect, delay);
        };
      } catch {
        startFallbackPolling();
      }
    };

    connect();

    return () => {
      closedByCleanup = true;
      if (reconnectTimer !== null) clearTimeout(reconnectTimer);
      if (pollTimer !== null) clearInterval(pollTimer);
      if (pingTimer !== null) clearInterval(pingTimer);
      if (ws) {
        try {
          ws.close();
        } catch {
          // ignore
        }
      }
    };
  }, [userId, marketId]);

  return { status, lastUpdatedAt, isStale: Date.now() - lastUpdatedAt > 45000 };
}
