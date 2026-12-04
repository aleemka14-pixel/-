import { WebSocketServer } from 'ws';
import { matrixStore } from '../database/matrix-store.js';
import { authRbacService } from './auth-rbac-service.js';

function sanitizePublicTradePayload(trade) {
  if (!trade || typeof trade !== 'object') return trade;
  return {
    id: trade.id,
    marketId: trade.marketId,
    marketTitle: trade.marketTitle,
    outcomeId: trade.outcomeId,
    side: trade.side,
    shares: trade.shares,
    price: trade.price,
    notionalUsd: trade.notionalUsd,
    feeUsd: trade.feeUsd,
    timestamp: trade.timestamp,
  };
}

/**
 * MATRIX REAL-TIME WEBSOCKET GATEWAY
 *
 * Streams live market prices, anonymized executed trades, market status transitions,
 * and authenticated private user order/position/notification events.
 */
class RealtimeWsGateway {
  constructor() {
    this.wss = null;
    this.clients = new Set();
    this.unsubscribeStore = null;
    this.heartbeatInterval = null;
  }

  attach(httpServer) {
    if (this.wss) return;
    this.wss = new WebSocketServer({ noServer: true });

    httpServer.on('upgrade', (request, socket, head) => {
      try {
        const url = new URL(request.url || '/', `http://${request.headers.host || 'localhost'}`);
        if (url.pathname === '/ws' || url.pathname === '/api/ws') {
          this.wss.handleUpgrade(request, socket, head, (ws) => {
            this.wss.emit('connection', ws, request);
          });
        }
      } catch {
        socket.destroy();
      }
    });

    this.wss.on('connection', (ws, req) => {
      const clientMeta = {
        ws,
        userId: null,
        subscribedMarkets: new Set(),
        isAlive: true,
        connectedAt: Date.now(),
      };
      this.clients.add(clientMeta);

      try {
        const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
        const mkt = url.searchParams.get('marketId');
        if (mkt) clientMeta.subscribedMarkets.add(mkt);
      } catch {
        // ignore query parse errors
      }

      ws.send(
        JSON.stringify({
          type: 'ws:connected',
          timestamp: Date.now(),
          serverTime: new Date().toISOString(),
        })
      );

      ws.on('pong', () => {
        clientMeta.isAlive = true;
      });

      ws.on('message', async (raw) => {
        try {
          const msg = JSON.parse(String(raw));
          if (msg.type === 'ping') {
            ws.send(JSON.stringify({ type: 'pong', timestamp: Date.now() }));
          } else if (msg.type === 'subscribe:market' && msg.marketId) {
            clientMeta.subscribedMarkets.add(String(msg.marketId));
          } else if (msg.type === 'unsubscribe:market' && msg.marketId) {
            clientMeta.subscribedMarkets.delete(String(msg.marketId));
          } else if (msg.type === 'auth:authenticate' && typeof msg.token === 'string' && msg.token.trim()) {
            const authRes = await authRbacService.authenticateBearerToken(msg.token.trim());
            if (authRes?.authenticated && authRes.uid) {
              clientMeta.userId = authRes.uid;
            } else {
              clientMeta.userId = null;
            }
          } else if (msg.type === 'auth:signout') {
            clientMeta.userId = null;
          }
        } catch {
          // ignore malformed client frames
        }
      });

      ws.on('close', () => {
        this.clients.delete(clientMeta);
      });
    });

    this.unsubscribeStore = matrixStore.subscribe((event, payload) => {
      this.broadcastEvent(event, payload);
    });

    this.heartbeatInterval = setInterval(() => {
      for (const client of this.clients) {
        if (!client.isAlive) {
          client.ws.terminate();
          this.clients.delete(client);
          continue;
        }
        client.isAlive = false;
        if (client.ws.readyState === 1) {
          client.ws.ping();
        }
      }
    }, 30000);

    console.log('[MatrixRealtime] WebSocket gateway attached on /ws');
  }

  broadcastEvent(event, payload) {
    if (!this.wss || this.clients.size === 0) return;

    const safePayload = event === 'market:trade' ? sanitizePublicTradePayload(payload) : payload;
    const frame = JSON.stringify({ type: event, data: safePayload, timestamp: Date.now() });

    const isPrivateUserEvent =
      event === 'user:order' || event === 'user:position' || event === 'user:notification';

    for (const client of this.clients) {
      if (client.ws.readyState !== 1) continue;
      if (isPrivateUserEvent) {
        if (client.userId && payload?.userId === client.userId) {
          client.ws.send(frame);
        }
      } else {
        client.ws.send(frame);
      }
    }
  }

  getStats() {
    return {
      attached: Boolean(this.wss),
      connectedClients: this.clients.size,
    };
  }
}

export const realtimeWs = new RealtimeWsGateway();
