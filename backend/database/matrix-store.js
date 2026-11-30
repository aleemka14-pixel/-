import fs from 'fs';
import path from 'path';
import crypto from 'node:crypto';
import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getFirestore,
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  query,
  limit as fsLimit,
} from 'firebase/firestore';

function loadFirebaseConfig() {
  const env = process.env || {};
  let jsonCfg = {};
  try {
    const cfgPath = path.join(process.cwd(), 'firebase-applet-config.json');
    if (fs.existsSync(cfgPath)) {
      jsonCfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
    }
  } catch {
    // ignore
  }
  return {
    apiKey: env.VITE_FIREBASE_API_KEY || jsonCfg.apiKey || '',
    authDomain: env.VITE_FIREBASE_AUTH_DOMAIN || jsonCfg.authDomain || '',
    projectId: env.VITE_FIREBASE_PROJECT_ID || jsonCfg.projectId || '',
    storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET || jsonCfg.storageBucket || '',
    messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID || jsonCfg.messagingSenderId || '',
    appId: env.VITE_FIREBASE_APP_ID || jsonCfg.appId || '',
    firestoreDatabaseId:
      env.VITE_FIREBASE_FIRESTORE_DATABASE_ID ||
      jsonCfg.firestoreDatabaseId ||
      'ai-studio-8036f1f6-5204-4076-9a49-fc8a3d7ebda4',
  };
}

let cachedDb = null;
export function getMatrixFirestore() {
  if (cachedDb) return cachedDb;
  const cfg = loadFirebaseConfig();
  if (!cfg.projectId || !cfg.apiKey) return null;
  try {
    const app = getApps().length === 0 ? initializeApp(cfg) : getApp();
    cachedDb = getFirestore(app, cfg.firestoreDatabaseId);
    return cachedDb;
  } catch (err) {
    console.warn('[MatrixStore] Firestore init fallback:', err?.message || err);
    return null;
  }
}

/**
 * Per-key asynchronous mutex to guarantee atomic sequential execution
 * of balance, order matching, and settlement operations against race conditions.
 */
class KeyedMutex {
  constructor() {
    this.chains = new Map();
  }
  async runExclusive(key, fn) {
    const prev = this.chains.get(key) || Promise.resolve();
    let release;
    const next = new Promise((resolve) => {
      release = resolve;
    });
    const queued = prev.then(() => next);
    this.chains.set(key, queued);
    try {
      await prev;
      return await fn();
    } finally {
      release();
      if (this.chains.get(key) === queued) {
        this.chains.delete(key);
      }
    }
  }
}

export const storeMutex = new KeyedMutex();

export const DEFAULT_CATEGORIES = [
  { id: 'cat_politics', name: 'Politics', slug: 'politics', description: 'Elections, legislation, and policy outcomes', enabled: true, sortOrder: 1 },
  { id: 'cat_sports', name: 'Sports', slug: 'sports', description: 'Global championships, leagues, and major tournaments', enabled: true, sortOrder: 2 },
  { id: 'cat_crypto', name: 'Crypto', slug: 'crypto', description: 'Digital assets, protocol upgrades, and on-chain milestones', enabled: true, sortOrder: 3 },
  { id: 'cat_finance', name: 'Finance', slug: 'finance', description: 'Central bank rates, equities, inflation, and macro indicators', enabled: true, sortOrder: 4 },
  { id: 'cat_technology', name: 'Technology', slug: 'technology', description: 'AI benchmarks, orbital aerospace, hardware launches, and science', enabled: true, sortOrder: 5 },
  { id: 'cat_world_events', name: 'World Events', slug: 'world-events', description: 'Geopolitics, climate accords, and global milestones', enabled: true, sortOrder: 6 },
  { id: 'cat_entertainment', name: 'Entertainment', slug: 'entertainment', description: 'Awards, global box office, and cultural releases', enabled: true, sortOrder: 7 },
];

export const DEFAULT_SYSTEM_SETTINGS = {
  tradingMode: process.env.TRADING_MODE === 'production' ? 'production' : 'demo',
  makerFeeBps: 0,
  takerFeeBps: 150, // 1.50%
  minOrderShares: 1,
  maxOrderShares: 100000,
  maxMarketExposureUsd: 50000,
  maxDailyWithdrawalUsd: 25000,
  minDepositUsd: 10,
  maxDepositUsd: 50000,
  blockedJurisdictions: (process.env.BLOCKED_JURISDICTIONS || 'KP,IR,SY,CU')
    .split(',')
    .map((s) => s.trim().toUpperCase())
    .filter(Boolean),
  requireKycForProduction: process.env.REQUIRE_KYC_FOR_PRODUCTION !== 'false',
  maintenanceMode: false,
  tradingHalted: false,
  announcementText: '',
  isAnnouncementEnabled: false,
  updatedAt: Date.now(),
};

/**
 * Authoritative Matrix Backend State Store
 * Coordinates Firestore persistence + low-latency operational state for
 * prediction markets, orders, trades, positions, double-entry ledger, compliance, and audit logs.
 */
class MatrixStore {
  constructor() {
    this.initialized = false;
    this.initPromise = null;
    this.firestoreOnline = true;
    this.quotaExceeded = false;

    this.users = new Map();
    this.sessions = new Map();
    this.emailVerifications = new Map();
    this.passwordResets = new Map();
    this.loginHistory = [];

    this.categories = new Map(DEFAULT_CATEGORIES.map((c) => [c.id, c]));
    this.markets = new Map();
    this.marketPriceHistory = new Map(); // marketId -> Array<{ t, yes, no, volume, outcomePrices? }>

    this.orders = new Map(); // orderId -> Order
    this.trades = []; // Array<Trade>
    this.positions = new Map(); // `${mode}:${userId}:${marketId}:${outcomeId}` -> Position

    this.wallets = new Map(); // `${mode}:${userId}` -> Wallet
    this.ledgerEntries = []; // Immutable double-entry ledger entries
    this.processedIdempotencyKeys = new Set();

    this.providers = new Map();
    this.providerMarkets = new Map();

    this.notifications = new Map(); // userId -> Array<Notification>
    this.marketResolutions = new Map();
    this.auditLogs = [];
    this.riskEvents = [];
    this.complianceProfiles = new Map();
    this.watchlists = new Map(); // userId -> Set<marketId>

    this.systemSettings = { ...DEFAULT_SYSTEM_SETTINGS };
    this.subscribers = new Set();
  }

  subscribe(listener) {
    this.subscribers.add(listener);
    return () => this.subscribers.delete(listener);
  }

  emit(event, payload) {
    for (const listener of this.subscribers) {
      try {
        listener(event, payload);
      } catch (err) {
        console.warn('[MatrixStore] Subscriber error:', err?.message || err);
      }
    }
  }

  async persistDoc(collectionName, docId, data) {
    if (process.env.NODE_TEST_CONTEXT || process.env.NODE_ENV === 'test') return false;
    if (this.quotaExceeded || !this.firestoreOnline) return false;
    const db = getMatrixFirestore();
    if (!db) return false;
    try {
      const clean = JSON.parse(JSON.stringify(data));
      await setDoc(doc(db, collectionName, String(docId)), clean, { merge: true });
      return true;
    } catch (err) {
      const msg = String(err?.message || err).toLowerCase();
      if (msg.includes('quota') || msg.includes('resource-exhausted')) {
        this.quotaExceeded = true;
      } else if (msg.includes('permission') || msg.includes('offline') || msg.includes('unavailable')) {
        this.firestoreOnline = false;
      }
      return false;
    }
  }

  async loadCollectionSafe(collectionName, maxDocs = 200) {
    if (process.env.NODE_TEST_CONTEXT || process.env.NODE_ENV === 'test') return [];
    if (this.quotaExceeded || !this.firestoreOnline) return [];
    const db = getMatrixFirestore();
    if (!db) return [];
    try {
      const snap = await getDocs(query(collection(db, collectionName), fsLimit(maxDocs)));
      return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    } catch (err) {
      const msg = String(err?.message || err).toLowerCase();
      if (msg.includes('quota') || msg.includes('resource-exhausted')) {
        this.quotaExceeded = true;
      }
      return [];
    }
  }

  async checkDatabaseHealth() {
    const db = getMatrixFirestore();
    if (!db) {
      return { status: 'degraded', backend: 'memory-only', reason: 'Firestore config missing' };
    }
    if (this.quotaExceeded) {
      return { status: 'degraded', backend: 'memory-cache', reason: 'Firestore daily quota reached' };
    }
    try {
      await getDoc(doc(db, 'system_settings', 'matrix_core'));
      this.firestoreOnline = true;
      return { status: 'healthy', backend: 'firestore', databaseId: loadFirebaseConfig().firestoreDatabaseId };
    } catch (err) {
      return { status: 'degraded', backend: 'memory-cache', reason: err?.message || 'Firestore unreachable' };
    }
  }

  newId(prefix = 'mtx') {
    return `${prefix}_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
  }

  addAuditLog({ actorId, actorRole = 'System', action, module, targetId = null, before = null, after = null, metadata = {}, ip = '127.0.0.1' }) {
    const entry = {
      id: this.newId('aud'),
      actorId: actorId || 'system',
      actorRole,
      action,
      module,
      targetId,
      before,
      after,
      metadata,
      ip,
      timestamp: Date.now(),
      createdAt: new Date().toISOString(),
    };
    this.auditLogs.unshift(entry);
    if (this.auditLogs.length > 2000) this.auditLogs.length = 2000;
    this.persistDoc('audit_logs', entry.id, entry);
    return entry;
  }

  addRiskEvent({ userId = null, marketId = null, eventType, severity = 'medium', message, details = {} }) {
    const event = {
      id: this.newId('rsk'),
      userId,
      marketId,
      eventType,
      severity,
      message,
      details,
      resolved: false,
      timestamp: Date.now(),
      createdAt: new Date().toISOString(),
    };
    this.riskEvents.unshift(event);
    if (this.riskEvents.length > 1000) this.riskEvents.length = 1000;
    this.persistDoc('risk_events', event.id, event);
    this.emit('risk:event', event);
    return event;
  }

  addNotification(userId, { title, message, type = 'info', link = null, metadata = {} }) {
    if (!userId) return null;
    const notif = {
      id: this.newId('ntf'),
      userId,
      title,
      message,
      type,
      link,
      metadata,
      read: false,
      timestamp: Date.now(),
      createdAt: new Date().toISOString(),
    };
    const list = this.notifications.get(userId) || [];
    list.unshift(notif);
    if (list.length > 100) list.length = 100;
    this.notifications.set(userId, list);
    this.persistDoc('notifications', notif.id, notif);
    this.emit('user:notification', notif);
    return notif;
  }
}

export const matrixStore = new MatrixStore();
