import "dotenv/config";
import express from "express";
import path from "path";
import { createServer as createViteServer } from "vite";
import apiGatewayHandler from "./api/index.js";
import { reliabilityManager } from "./backend/services/reliability-manager.js";
import { rateLimiter, webhookRateLimit, depositRateLimit, withdrawRateLimit, adminRateLimit } from "./middleware/rate-limit.js";

async function startServer() {
  const app = express();
  const PORT = 3000;

  // CORS & Security Headers Middleware
  app.use((req, res, next) => {
    const origin = req.headers.origin;
    if (origin) {
      res.setHeader("Access-Control-Allow-Origin", origin as string);
      res.setHeader("Vary", "Origin");
      res.setHeader("Access-Control-Allow-Credentials", "true");
    } else {
      res.setHeader("Access-Control-Allow-Origin", "*");
    }
    res.setHeader("Access-Control-Allow-Methods", "GET,OPTIONS,PATCH,DELETE,POST,PUT");
    res.setHeader(
      "Access-Control-Allow-Headers",
      "X-CSRF-Token, X-Requested-With, Accept, Accept-Version, Content-Length, Content-MD5, Content-Type, Date, X-Api-Version, Authorization, Idempotency-Key, x-idempotency-key, x-admin-passkey, X-Admin-Passkey"
    );

    if (req.method === "OPTIONS") {
      return res.status(200).end();
    }
    next();
  });

  // Body parsers
  app.use(express.json());
  app.use(express.urlencoded({ extended: true }));

  // Apply endpoint-specific rate limiting
  app.use("/api/webhook", webhookRateLimit);
  app.use("/api/payment-webhook", webhookRateLimit);
  app.use("/api/create-deposit", depositRateLimit);
  app.use("/api/create-payment", depositRateLimit);
  app.use("/api/create-withdraw", withdrawRateLimit);
  app.use("/api/create-withdrawal", withdrawRateLimit);
  app.use("/api/admin", adminRateLimit);

  // Central API Gateway Router for all /api endpoints
  const handleApi = async (req: express.Request, res: express.Response) => {
    try {
      res.setHeader("Content-Type", "application/json");
      if (typeof apiGatewayHandler === "function") {
        await apiGatewayHandler(req, res);
      } else {
        const fullPath = path.join(process.cwd(), "api", "index.js");
        const module = await import(`file://${fullPath}`);
        const handler = module.default || module.handler;
        if (typeof handler === "function") {
          await handler(req, res);
        } else if (!res.headersSent) {
          res.status(404).json({ success: false, error: `API handler for ${req.originalUrl || req.url} not found.` });
        }
      }
    } catch (err: any) {
      console.error(`Error in API handler for ${req.originalUrl || req.url}:`, err);
      if (!res.headersSent) {
        res.status(500).json({ success: false, error: err.message || "Internal Server Error" });
      }
    }

    // Fallback if route handler did not send headers
    if (!res.headersSent) {
      res.setHeader("Content-Type", "application/json");
      res.status(404).json({
        success: false,
        error: `API route '${req.originalUrl || req.url}' not found.`,
        errorCode: "NOT_FOUND"
      });
    }
  };

  app.all("/api", handleApi);
  app.all("/api/*", handleApi);

  // Global Express JSON Error Handler for API routes
  app.use("/api*", (err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
    console.error("Express API Error caught:", err);
    if (!res.headersSent) {
      res.setHeader("Content-Type", "application/json");
      res.status(err.status || err.statusCode || 500).json({
        success: false,
        error: err.message || "An internal server error occurred."
      });
    }
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    // Explicitly prevent Vite middleware from handling /api routes
    app.use((req, res, next) => {
      const url = req.originalUrl || req.url || '';
      if (url.startsWith('/api')) {
        if (!res.headersSent) {
          res.setHeader('Content-Type', 'application/json');
          return res.status(404).json({ success: false, error: `API route '${url}' not found.`, errorCode: 'NOT_FOUND' });
        }
        return;
      }
      vite.middlewares(req, res, next);
    });
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      if (req.path.startsWith('/api')) {
        if (!res.headersSent) {
          res.setHeader('Content-Type', 'application/json');
          return res.status(404).json({ success: false, error: `API route '${req.path}' not found.`, errorCode: 'NOT_FOUND' });
        }
        return;
      }
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  const http = await import("node:http");
  const { realtimeWs } = await import("./backend/services/realtime-ws.js");
  const server = http.createServer(app);
  realtimeWs.attach(server);

  server.listen(PORT, "0.0.0.0", () => {
    console.log(`Matrix Server running on http://localhost:${PORT}`);
    // Start reliability management and background jobs scheduler
    reliabilityManager.start();
  });
}

startServer();
