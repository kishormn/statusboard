import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

const __dirname = dirname(fileURLToPath(import.meta.url));
const DB_PATH = join(__dirname, '..', 'data', 'statusboard-db.json');

export const DEFAULT_SERVICES = [
  'API Gateway',
  'Checkout & Payments',
  'Auth & SSO',
  'Realtime Sync',
  'Customer Portal',
  'Webhook Delivery',
  'Search Index',
];

export const SEVERITY_RANK = {
  operational: 0,
  minor: 1,
  major: 2,
  critical: 3,
};

export function hashPassword(plainPassword) {
  const salt = randomBytes(16).toString('hex');
  const derived = scryptSync(String(plainPassword), salt, 64).toString('hex');
  const fingerprint = createHash('sha256').update(`${salt}:${derived}`).digest('hex').slice(0, 8);
  return { salt, hash: derived, fingerprint };
}

export function verifyPassword(plainPassword, record) {
  if (!record?.salt || !record?.hash) return false;
  const candidate = scryptSync(String(plainPassword), record.salt, 64);
  const stored = Buffer.from(record.hash, 'hex');
  if (candidate.length !== stored.length) return false;
  return timingSafeEqual(candidate, stored);
}

function minutesAgo(mins) {
  return new Date(Date.now() - mins * 60_000).toISOString();
}

export function createSeedOutages() {
  return [
    {
      id: 'INC-2408',
      title: 'Elevated latency on Checkout & Payments API',
      severity: 'major',
      stage: 'identified',
      status: 'active',
      services: ['Checkout & Payments', 'API Gateway'],
      statusMessage:
        'We have identified connection pool saturation on our primary US-East payment processor cluster. Traffic is currently being drained to our secondary region and checkout p95 latency is already dropping.',
      author: 'Maya Chen · Payments SRE',
      adminId: 'ADM-101',
      createdAt: minutesAgo(74),
      updatedAt: minutesAgo(11),
      resolvedAt: null,
      updates: [
        {
          id: 'upd-102',
          stage: 'identified',
          message:
            'We have identified connection pool saturation on our primary US-East payment processor cluster. Traffic is currently being drained to our secondary region and checkout p95 latency is already dropping.',
          author: 'Maya Chen · Payments SRE',
          adminId: 'ADM-101',
          timestamp: minutesAgo(11),
        },
        {
          id: 'upd-101',
          stage: 'investigating',
          message:
            'Customers may experience intermittent 4–6 second delays or timeout retries when completing card checkouts. Our on-call engineers are investigating upstream gateway telemetry.',
          author: 'Maya Chen · Payments SRE',
          adminId: 'ADM-101',
          timestamp: minutesAgo(74),
        },
      ],
    },
    {
      id: 'INC-2409',
      title: 'Delayed outbound Webhook Delivery events',
      severity: 'minor',
      stage: 'monitoring',
      status: 'active',
      services: ['Webhook Delivery'],
      statusMessage:
        'Additional queue workers have been provisioned and the delivery backlog has decreased by 85%. Events are now arriving within 20 seconds while we continue monitoring queue depth.',
      author: 'Devon Patel · Platform Ops',
      adminId: 'ADM-102',
      createdAt: minutesAgo(142),
      updatedAt: minutesAgo(19),
      resolvedAt: null,
      updates: [
        {
          id: 'upd-203',
          stage: 'monitoring',
          message:
            'Additional queue workers have been provisioned and the delivery backlog has decreased by 85%. Events are now arriving within 20 seconds while we continue monitoring queue depth.',
          author: 'Devon Patel · Platform Ops',
          adminId: 'ADM-102',
          timestamp: minutesAgo(19),
        },
        {
          id: 'upd-202',
          stage: 'identified',
          message:
            'A burst of high-volume retry payloads caused head-of-line queuing on partition 4. We are scaling worker concurrency to drain the queue safely without dropping events.',
          author: 'Devon Patel · Platform Ops',
          adminId: 'ADM-102',
          timestamp: minutesAgo(88),
        },
        {
          id: 'upd-201',
          stage: 'investigating',
          message:
            'We are investigating reports of outbound webhooks arriving 3 to 8 minutes behind real time. No webhook payloads are being lost.',
          author: 'Devon Patel · Platform Ops',
          adminId: 'ADM-102',
          timestamp: minutesAgo(142),
        },
      ],
    },
    {
      id: 'INC-2405',
      title: 'Intermittent SSO login redirects for SAML workspaces',
      severity: 'minor',
      stage: 'resolved',
      status: 'resolved',
      services: ['Auth & SSO', 'Customer Portal'],
      statusMessage:
        'Certificate rotation cache synchronization has been completed across all edge nodes. SAML sign-ins are succeeding normally.',
      author: 'Elena Morales · Identity Team',
      adminId: 'ADM-103',
      createdAt: minutesAgo(420),
      updatedAt: minutesAgo(310),
      resolvedAt: minutesAgo(310),
      updates: [
        {
          id: 'upd-302',
          stage: 'resolved',
          message:
            'Certificate rotation cache synchronization has been completed across all edge nodes. SAML sign-ins are succeeding normally.',
          author: 'Elena Morales · Identity Team',
          adminId: 'ADM-103',
          timestamp: minutesAgo(310),
        },
        {
          id: 'upd-301',
          stage: 'investigating',
          message:
            'Some enterprise SAML users were briefly prompted to re-authenticate during a scheduled key rollover.',
          author: 'Elena Morales · Identity Team',
          adminId: 'ADM-103',
          timestamp: minutesAgo(420),
        },
      ],
    },
  ];
}

function createInitialDb() {
  const now = new Date().toISOString();
  const idAdminCreds = hashPassword('MasterID@2026');
  const mayaCreds = hashPassword('Status@2026');
  const devonCreds = hashPassword('OpsTeam@2026');

  return {
    outages: createSeedOutages(),
    idAdmins: [
      {
        id: 'IDADMIN-01',
        fullName: 'Chief Identity Admin',
        role: 'ID Administrator',
        status: 'active',
        ...idAdminCreds,
        createdAt: now,
        updatedAt: now,
        passwordUpdatedAt: now,
      },
    ],
    admins: [
      {
        id: 'ADM-101',
        fullName: 'Maya Chen',
        role: 'Payments SRE',
        status: 'active',
        ...mayaCreds,
        createdAt: minutesAgo(1800),
        updatedAt: minutesAgo(1800),
        passwordUpdatedAt: minutesAgo(1800),
      },
      {
        id: 'ADM-102',
        fullName: 'Devon Patel',
        role: 'Platform Ops',
        status: 'active',
        ...devonCreds,
        createdAt: minutesAgo(1440),
        updatedAt: minutesAgo(1440),
        passwordUpdatedAt: minutesAgo(1440),
      },
    ],
    outageAuditLog: [],
    idAdminAuditLog: [],
    sessions: {
      admin: {},
      idAdmin: {},
    },
  };
}

class StatusBoardDB {
  constructor() {
    this.data = this.#load();
  }

  #load() {
    try {
      if (existsSync(DB_PATH)) {
        const parsed = JSON.parse(readFileSync(DB_PATH, 'utf8'));
        if (parsed && Array.isArray(parsed.outages) && Array.isArray(parsed.admins)) {
          parsed.sessions = parsed.sessions || { admin: {}, idAdmin: {} };
          parsed.outageAuditLog = parsed.outageAuditLog || [];
          parsed.idAdminAuditLog = parsed.idAdminAuditLog || [];
          parsed.idAdmins = (parsed.idAdmins || []).map((a) => ({
            ...a,
            passwordUpdatedAt: a.passwordUpdatedAt || a.updatedAt || a.createdAt,
          }));
          return parsed;
        }
      }
    } catch {
      // recreate clean seed on corruption
    }
    const seed = createInitialDb();
    this.data = seed;
    this.save();
    return seed;
  }

  save() {
    mkdirSync(dirname(DB_PATH), { recursive: true });
    writeFileSync(DB_PATH, JSON.stringify(this.data, null, 2), 'utf8');
  }

  // ---- Sessions ----
  createSession(kind, account) {
    const token = randomBytes(24).toString('hex');
    this.data.sessions[kind][token] = {
      id: account.id,
      fullName: account.fullName,
      role: account.role,
      createdAt: new Date().toISOString(),
    };
    this.save();
    return token;
  }

  getSession(kind, token) {
    if (!token) return null;
    const sess = this.data.sessions[kind]?.[token];
    if (!sess) return null;

    if (kind === 'admin') {
      const liveAcc = this.data.admins.find((a) => a.id === sess.id);
      if (!liveAcc || liveAcc.status !== 'active') {
        delete this.data.sessions.admin[token];
        this.save();
        return null;
      }
      return {
        id: liveAcc.id,
        fullName: liveAcc.fullName,
        role: liveAcc.role,
      };
    }

    const liveIdAcc = this.data.idAdmins.find((a) => a.id === sess.id);
    if (!liveIdAcc || liveIdAcc.status !== 'active') {
      delete this.data.sessions.idAdmin[token];
      this.save();
      return null;
    }
    return {
      id: liveIdAcc.id,
      fullName: liveIdAcc.fullName,
      role: liveIdAcc.role,
    };
  }

  revokeSession(kind, token) {
    if (token && this.data.sessions[kind]?.[token]) {
      delete this.data.sessions[kind][token];
      this.save();
    }
  }

  revokeAdminSessionsById(adminId) {
    for (const [tok, sess] of Object.entries(this.data.sessions.admin)) {
      if (sess.id === adminId) {
        delete this.data.sessions.admin[tok];
      }
    }
    this.save();
  }

  revokeIdAdminSessionsById(idAdminId, exceptToken = '') {
    for (const [tok, sess] of Object.entries(this.data.sessions.idAdmin)) {
      if (sess.id === idAdminId && tok !== exceptToken) {
        delete this.data.sessions.idAdmin[tok];
      }
    }
    this.save();
  }

  updateIdAdminSessionIdentity(oldId, account) {
    for (const sess of Object.values(this.data.sessions.idAdmin)) {
      if (sess.id === oldId) {
        sess.id = account.id;
        sess.fullName = account.fullName;
        sess.role = account.role;
      }
    }
    this.save();
  }

  // ---- Sanitized Admin View (never leaks password hash or salt) ----
  publicAdminRecord(a, accountType = 'admin') {
    return {
      id: a.id,
      accountType,
      fullName: a.fullName,
      role: a.role,
      status: a.status,
      fingerprint: a.fingerprint,
      createdAt: a.createdAt,
      updatedAt: a.updatedAt,
      passwordUpdatedAt: a.passwordUpdatedAt || a.updatedAt || a.createdAt,
    };
  }

  // ---- Sorted Outages ----
  getSortedOutages() {
    return [...this.data.outages].sort((a, b) => {
      if (a.status !== b.status) return a.status === 'active' ? -1 : 1;
      if (a.status === 'active') {
        const sevDiff = (SEVERITY_RANK[b.severity] || 0) - (SEVERITY_RANK[a.severity] || 0);
        if (sevDiff !== 0) return sevDiff;
      }
      return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
    });
  }

  nextOutageId() {
    const nums = this.data.outages
      .map((o) => Number(String(o.id).replace(/\D/g, '')))
      .filter((n) => !Number.isNaN(n));
    const max = nums.length ? Math.max(...nums) : 2409;
    return `INC-${max + 1}`;
  }

  nextLogId(prefix) {
    return `${prefix}-${Date.now().toString(36).toUpperCase()}`;
  }

  recordOutageAudit(entry) {
    this.data.outageAuditLog.unshift(entry);
    if (this.data.outageAuditLog.length > 200) {
      this.data.outageAuditLog.length = 200;
    }
    this.save();
  }

  recordIdAdminAudit(entry) {
    this.data.idAdminAuditLog.unshift(entry);
    if (this.data.idAdminAuditLog.length > 200) {
      this.data.idAdminAuditLog.length = 200;
    }
    this.save();
  }
}

export const db = new StatusBoardDB();
