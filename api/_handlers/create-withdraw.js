import fs from 'fs';
import path from 'path';
import { initializeApp, getApps, getApp } from 'firebase/app';
import { getFirestore } from 'firebase/firestore';
import { withdrawalService } from '../../backend/services/withdrawal-service.js';
import { verifyAuthToken } from '../../backend/utils/auth-verifier.js';

// Safe Firebase App initialization
let firebaseConfig;
try {
  const configPath = path.join(process.cwd(), 'firebase-applet-config.json');
  if (fs.existsSync(configPath)) {
    firebaseConfig = JSON.parse(fs.readFileSync(configPath, 'utf8'));
  }
} catch (e) {
  console.warn('[Withdraw API] Config read warning:', e.message);
}

if (!firebaseConfig) {
  firebaseConfig = {
    projectId: process.env.VITE_FIREBASE_PROJECT_ID || 'gen-lang-client-0100195413',
    appId: process.env.VITE_FIREBASE_APP_ID || '1:996872918053:web:2511101fd327cf9f7e1bcc',
    apiKey: process.env.VITE_FIREBASE_API_KEY || 'AIzaSyCl-J4tP32LvcMtExXC_c84fqbTr6VdFs0',
    authDomain: process.env.VITE_FIREBASE_AUTH_DOMAIN || 'gen-lang-client-0100195413.firebaseapp.com',
    firestoreDatabaseId: process.env.VITE_FIREBASE_FIRESTORE_DATABASE_ID || 'ai-studio-8036f1f6-5204-4076-9a49-fc8a3d7ebda4',
    storageBucket: process.env.VITE_FIREBASE_STORAGE_BUCKET || 'gen-lang-client-0100195413.firebasestorage.app',
    messagingSenderId: process.env.VITE_FIREBASE_MESSAGING_SENDER_ID || '996872918053'
  };
}

let app;
if (getApps().length === 0) {
  app = initializeApp(firebaseConfig);
} else {
  app = getApp();
}

const dbId = firebaseConfig.firestoreDatabaseId || process.env.VITE_FIREBASE_FIRESTORE_DATABASE_ID;
const db = dbId ? getFirestore(app, dbId) : getFirestore(app);

/**
 * Vercel Serverless Function Handler: create-withdraw
 * Authenticates Firebase Bearer ID Token and delegates to Withdrawal Service.
 */
export default async function handler(req, res) {
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,OPTIONS,PATCH,DELETE,POST,PUT');
  res.setHeader(
    'Access-Control-Allow-Headers',
    'X-CSRF-Token, X-Requested-With, Accept, Accept-Version, Content-Length, Content-MD5, Content-Type, Date, X-Api-Version, Authorization'
  );

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'POST') {
    res.setHeader('Allow', ['POST']);
    return res.status(405).json({
      success: false,
      error: `Method ${req.method} Not Allowed. Only POST is supported.`,
      errorCode: "METHOD_NOT_ALLOWED"
    });
  }

  let clientIp = '127.0.0.1';
  const xForwardedFor = req.headers['x-forwarded-for'];
  if (xForwardedFor) {
    const rawIps = Array.isArray(xForwardedFor) ? xForwardedFor[0] : xForwardedFor;
    clientIp = rawIps.split(',')[0].trim();
  } else if (req.socket && req.socket.remoteAddress) {
    clientIp = req.socket.remoteAddress;
  } else if (req.ip) {
    clientIp = req.ip;
  }

  // Mandatory Server-Side Token Authentication
  const authResult = await verifyAuthToken(req);
  if (!authResult.authenticated) {
    return res.status(401).json({
      success: false,
      error: authResult.error,
      errorCode: authResult.errorCode
    });
  }

  try {
    const payload = {
      ...(req.body || {}),
      authenticatedUid: authResult.uid,
      userId: authResult.uid
    };

    const result = await withdrawalService.createWithdrawal(db, payload, clientIp);
    return res.status(result.statusCode).json(result.body);
  } catch (error) {
    console.error("[Withdrawal API] Critical unhandled error:", error);
    return res.status(500).json({
      success: false,
      error: error.message || "Internal Server Error during withdrawal creation.",
      errorCode: "SERVER_ERROR"
    });
  }
}
