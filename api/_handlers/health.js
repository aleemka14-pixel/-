import { reliabilityManager } from '../../backend/services/reliability-manager.js';

/**
 * Vercel Serverless Function Handler: health
 */
import { matrixStore } from '../../backend/database/matrix-store.js';
import { realtimeWs } from '../../backend/services/realtime-ws.js';

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,OPTIONS');
  res.setHeader(
    'Access-Control-Allow-Headers',
    'X-CSRF-Token, X-Requested-With, Accept, Accept-Version, Content-Length, Content-MD5, Content-Type, Date, X-Api-Version'
  );

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  try {
    const [health, matrixDbHealth] = await Promise.all([
      reliabilityManager.runHealthCheck(),
      matrixStore.checkDatabaseHealth(),
    ]);

    const dbStatus = health.services?.firebase?.status === 'healthy' || matrixDbHealth.status === 'healthy' ? 'online' : 'degraded';
    const walletStatus = health.services?.walletProvider?.status === 'healthy' ? 'operational' : 'degraded';
    const paymentStatus = health.services?.paymentGateway?.status === 'healthy' ? 'operational' : 'degraded';

    const overallStatus = (dbStatus === 'online' && walletStatus === 'operational' && paymentStatus === 'operational')
      ? 'healthy'
      : 'degraded';

    return res.status(200).json({
      service: 'matrix-prediction-market',
      status: overallStatus,
      tradingMode: matrixStore.systemSettings.tradingMode,
      database: dbStatus,
      matrixDatabase: matrixDbHealth,
      websocket: realtimeWs.getStats(),
      marketsCount: matrixStore.markets.size,
      walletService: walletStatus,
      paymentService: paymentStatus,
      timestamp: health.timestamp || Date.now(),
      details: health.services
    });
  } catch (error) {
    console.error("[API /api/health Error]:", error);
    return res.status(500).json({
      status: 'error',
      database: 'unknown',
      walletService: 'unknown',
      paymentService: 'unknown',
      timestamp: Date.now(),
      error: error.message || "Internal Server Error"
    });
  }
}
