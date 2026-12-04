/**
 * Static / GitHub Pages Fallback Engine
 *
 * When StatusBoard is hosted statically (e.g., GitHub Pages) with no Node /api server,
 * this module provides full client-side persistence (localStorage), Web Crypto SHA-256
 * password verification, ID Admin + Outage Admin role enforcement, and optional direct
 * Google Sheets logging via a Google Apps Script Web App webhook URL.
 */

const STATIC_DB_KEY = 'statusboard.static.db.v1';
const WEBHOOK_URL_KEY = 'statusboard.sheets.webhook.v1';

export const STATIC_SHEET_URLS = {
  outageAuditUrl:
    'https://docs.google.com/spreadsheets/d/1ORONYAVDz4LA4b7RnEvYGlEEbavz8ZEgyUWV6HMojLg/edit',
  idAdminUrl:
    'https://docs.google.com/spreadsheets/d/15MsbieqeqHly5pBai3WuTo5Bpmal7vo2JnHKnCynNjQ/edit',
};

const SEVERITY_RANK = { operational: 0, minor: 1, major: 2, critical: 3 };

function minutesAgo(mins) {
  return new Date(Date.now() - mins * 60_000).toISOString();
}

async function sha256Hex(text) {
  const data = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function hashPasswordWeb(plainPassword, existingSalt = null) {
  const salt =
    existingSalt ||
    [...crypto.getRandomValues(new Uint8Array(12))]
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  const hash = await sha256Hex(`${salt}:${plainPassword}`);
  return { salt, hash, fingerprint: hash.slice(0, 8) };
}

async function verifyPasswordWeb(plainPassword, record) {
  if (!record?.salt || !record?.hash) return false;
  const candidate = await sha256Hex(`${record.salt}:${plainPassword}`);
  return candidate === record.hash;
}

function createSeedOutages() {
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

export function getConfiguredWebhookUrl() {
  try {
    const saved = localStorage.getItem(WEBHOOK_URL_KEY);
    if (saved) return saved;
  } catch {
    // ignore
  }
  return import.meta.env.VITE_SHEETS_WEBHOOK_URL || '';
}

export function setConfiguredWebhookUrl(url) {
  try {
    const clean = String(url || '').trim();
    if (clean) localStorage.setItem(WEBHOOK_URL_KEY, clean);
    else localStorage.removeItem(WEBHOOK_URL_KEY);
  } catch {
    // ignore
  }
}

export function isValidAppsScriptUrl(url) {
  return /^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec(\?.*)?$/.test(
    String(url || '').trim()
  );
}

async function sendToAppsScriptWebhook(sheetType, row, overrideUrl = '') {
  const url = (overrideUrl || getConfiguredWebhookUrl()).trim();
  if (!url) return { synced: false };

  try {
    await fetch(url, {
      method: 'POST',
      mode: 'no-cors',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ sheetType, row }),
    });
    return { synced: true };
  } catch {
    return { synced: false };
  }
}

export async function testAppsScriptWebhook(url) {
  const clean = String(url || '').trim();
  if (!isValidAppsScriptUrl(clean)) {
    throw new Error(
      'Please paste a valid Google Apps Script Web App URL (https://script.google.com/macros/s/.../exec).'
    );
  }
  const now = new Date().toISOString();
  const res = await sendToAppsScriptWebhook(
    'outage',
    [
      now,
      `TEST-${Date.now().toString(36).toUpperCase()}`,
      'CONNECTION_TEST',
      'SYSTEM',
      'GitHub Pages Webhook Verification',
      'minor',
      'monitoring',
      'active',
      'Google Sheets Bridge',
      'Verified live logging from StatusBoard on GitHub Pages.',
      'SYSTEM',
      'StatusBoard Web App',
    ],
    clean
  );
  if (!res.synced) {
    throw new Error('Could not reach the Google Apps Script URL. Check your network and try again.');
  }
  return true;
}

export class LocalFallbackEngine {
  constructor() {
    this.db = null;
  }

  async ensureReady() {
    if (this.db) return this.db;
    try {
      const raw = localStorage.getItem(STATIC_DB_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.outages) && Array.isArray(parsed.idAdmins)) {
          this.db = parsed;
          return this.db;
        }
      }
    } catch {
      // fall through to seed
    }

    const now = new Date().toISOString();
    const idAdminCreds = await hashPasswordWeb('MasterID@2026');
    const mayaCreds = await hashPasswordWeb('Status@2026');
    const devonCreds = await hashPasswordWeb('OpsTeam@2026');

    this.db = {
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
    };
    this.#save();
    return this.db;
  }

  #save() {
    try {
      localStorage.setItem(STATIC_DB_KEY, JSON.stringify(this.db));
    } catch {
      // ignore quota errors
    }
  }

  #sortedOutages() {
    return [...this.db.outages].sort((a, b) => {
      if (a.status !== b.status) return a.status === 'active' ? -1 : 1;
      if (a.status === 'active') {
        const d = (SEVERITY_RANK[b.severity] || 0) - (SEVERITY_RANK[a.severity] || 0);
        if (d !== 0) return d;
      }
      return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
    });
  }

  #publicAccount(a, accountType) {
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

  #nextOutageId() {
    const nums = this.db.outages
      .map((o) => Number(String(o.id).replace(/\D/g, '')))
      .filter((n) => !Number.isNaN(n));
    return `INC-${(nums.length ? Math.max(...nums) : 2409) + 1}`;
  }

  #nextLogId(prefix) {
    return `${prefix}-${Date.now().toString(36).toUpperCase()}`;
  }

  async getPublicStatus() {
    await this.ensureReady();
    return {
      outages: this.#sortedOutages(),
      sheets: STATIC_SHEET_URLS,
      syncedAt: new Date().toISOString(),
    };
  }

  async loginAdmin(adminId, password) {
    await this.ensureReady();
    const acc = this.db.admins.find((a) => a.id.toUpperCase() === adminId.trim().toUpperCase());
    if (!acc || !(await verifyPasswordWeb(password, acc))) {
      throw new Error('Invalid Admin ID or password.');
    }
    if (acc.status !== 'active') {
      throw new Error('This Admin ID is currently suspended. Contact your ID Admin.');
    }
    return {
      token: `static-admin:${acc.id}`,
      admin: this.#publicAccount(acc, 'admin'),
      sheets: STATIC_SHEET_URLS,
    };
  }

  async verifyAdminToken(token) {
    await this.ensureReady();
    if (!token?.startsWith('static-admin:')) return null;
    const id = token.slice('static-admin:'.length);
    const acc = this.db.admins.find((a) => a.id === id && a.status === 'active');
    return acc ? this.#publicAccount(acc, 'admin') : null;
  }

  async loginIdAdmin(adminId, password) {
    await this.ensureReady();
    const acc = this.db.idAdmins.find((a) => a.id.toUpperCase() === adminId.trim().toUpperCase());
    if (!acc || !(await verifyPasswordWeb(password, acc))) {
      throw new Error('Invalid ID Admin credentials.');
    }
    if (acc.status !== 'active') {
      throw new Error('This ID Admin account is currently suspended.');
    }
    return {
      token: `static-idadmin:${acc.id}`,
      idAdmin: this.#publicAccount(acc, 'id-admin'),
      sheets: STATIC_SHEET_URLS,
    };
  }

  async verifyIdAdminToken(token) {
    await this.ensureReady();
    if (!token?.startsWith('static-idadmin:')) return null;
    const id = token.slice('static-idadmin:'.length);
    const acc = this.db.idAdmins.find((a) => a.id === id && a.status === 'active');
    return acc ? this.#publicAccount(acc, 'id-admin') : null;
  }

  async getAdminWorkspace() {
    await this.ensureReady();
    return {
      outages: this.#sortedOutages(),
      auditLog: this.db.outageAuditLog,
      sheets: STATIC_SHEET_URLS,
    };
  }

  async #logOutageAudit(action, outage, admin) {
    const entry = {
      logId: this.#nextLogId('OUT'),
      timestamp: new Date().toISOString(),
      action,
      outageId: outage.id,
      title: outage.title,
      severity: outage.severity,
      stage: outage.stage,
      status: outage.status,
      services: outage.services || [],
      statusMessage: outage.statusMessage || '',
      adminId: admin.id,
      adminName: `${admin.fullName}${admin.role ? ` · ${admin.role}` : ''}`,
      sheetSynced: false,
    };
    const res = await sendToAppsScriptWebhook('outage', [
      entry.timestamp,
      entry.logId,
      entry.action,
      entry.outageId,
      entry.title,
      entry.severity,
      entry.stage,
      entry.status,
      entry.services.join('; '),
      entry.statusMessage,
      entry.adminId,
      entry.adminName,
    ]);
    entry.sheetSynced = Boolean(res.synced);
    this.db.outageAuditLog.unshift(entry);
    this.#save();
    return entry;
  }

  async addOutage(payload, admin) {
    await this.ensureReady();
    const now = new Date().toISOString();
    const authorLabel =
      String(payload.author || '').trim() ||
      `${admin.fullName}${admin.role ? ` · ${admin.role}` : ''}`;
    const incident = {
      id: this.#nextOutageId(),
      title: payload.title.trim(),
      severity: payload.severity || 'major',
      stage: payload.stage || 'investigating',
      status: 'active',
      services: [...payload.services],
      statusMessage: payload.statusMessage.trim(),
      author: authorLabel,
      adminId: admin.id,
      createdAt: now,
      updatedAt: now,
      resolvedAt: null,
      updates: [
        {
          id: `upd-${Date.now()}`,
          stage: payload.stage || 'investigating',
          message: payload.statusMessage.trim(),
          author: authorLabel,
          adminId: admin.id,
          timestamp: now,
        },
      ],
    };
    this.db.outages.unshift(incident);
    this.#save();
    const auditEntry = await this.#logOutageAudit('CREATE', incident, admin);
    return {
      outage: incident,
      outages: this.#sortedOutages(),
      auditEntry,
      auditLog: this.db.outageAuditLog,
    };
  }

  async editOutage(id, payload, admin) {
    await this.ensureReady();
    const existing = this.db.outages.find((o) => o.id === id);
    if (!existing) throw new Error('Outage not found.');
    const now = new Date().toISOString();
    const authorLabel =
      String(payload.author || '').trim() ||
      `${admin.fullName}${admin.role ? ` · ${admin.role}` : ''}`;
    const cleanMsg = payload.statusMessage.trim();
    const changed = cleanMsg !== existing.statusMessage || payload.stage !== existing.stage;
    if (payload.appendUpdate !== false && changed) {
      existing.updates.unshift({
        id: `upd-${Date.now()}`,
        stage: payload.stage,
        message: cleanMsg,
        author: authorLabel,
        adminId: admin.id,
        timestamp: now,
      });
    } else if (existing.updates[0]) {
      existing.updates[0] = {
        ...existing.updates[0],
        stage: payload.stage,
        message: cleanMsg,
        author: authorLabel,
        adminId: admin.id,
        timestamp: now,
      };
    }
    existing.title = payload.title.trim();
    existing.severity = payload.severity;
    existing.stage = payload.stage;
    existing.services = [...payload.services];
    existing.statusMessage = cleanMsg;
    existing.author = authorLabel;
    existing.adminId = admin.id;
    existing.updatedAt = now;
    this.#save();
    const auditEntry = await this.#logOutageAudit('EDIT', existing, admin);
    return {
      outage: existing,
      outages: this.#sortedOutages(),
      auditEntry,
      auditLog: this.db.outageAuditLog,
    };
  }

  async advanceStage(id, newStage, admin) {
    await this.ensureReady();
    const existing = this.db.outages.find((o) => o.id === id);
    if (!existing) throw new Error('Outage not found.');
    const stageMsgs = {
      investigating: 'Returned to active investigation while verifying root cause.',
      identified: 'Root cause identified. Engineering is actively applying mitigation.',
      monitoring: 'Mitigation deployed. Monitoring system telemetry for full stability.',
    };
    const now = new Date().toISOString();
    const authorLabel = `${admin.fullName}${admin.role ? ` · ${admin.role}` : ''}`;
    const msg = stageMsgs[newStage] || existing.statusMessage;
    existing.stage = newStage;
    existing.statusMessage = msg;
    existing.author = authorLabel;
    existing.adminId = admin.id;
    existing.updatedAt = now;
    existing.updates.unshift({
      id: `upd-${Date.now()}`,
      stage: newStage,
      message: msg,
      author: authorLabel,
      adminId: admin.id,
      timestamp: now,
    });
    this.#save();
    const auditEntry = await this.#logOutageAudit('STAGE_CHANGE', existing, admin);
    return {
      outage: existing,
      outages: this.#sortedOutages(),
      auditEntry,
      auditLog: this.db.outageAuditLog,
    };
  }

  async closeOutage(id, resolutionMessage, admin) {
    await this.ensureReady();
    const existing = this.db.outages.find((o) => o.id === id);
    if (!existing) throw new Error('Outage not found.');
    const now = new Date().toISOString();
    const authorLabel = `${admin.fullName}${admin.role ? ` · ${admin.role}` : ''}`;
    const msg =
      resolutionMessage?.trim() || 'Service has been restored and all systems are operating normally.';
    existing.status = 'resolved';
    existing.stage = 'resolved';
    existing.statusMessage = msg;
    existing.author = authorLabel;
    existing.adminId = admin.id;
    existing.updatedAt = now;
    existing.resolvedAt = now;
    existing.updates.unshift({
      id: `upd-${Date.now()}`,
      stage: 'resolved',
      message: msg,
      author: authorLabel,
      adminId: admin.id,
      timestamp: now,
    });
    this.#save();
    const auditEntry = await this.#logOutageAudit('CLOSE', existing, admin);
    return {
      outage: existing,
      outages: this.#sortedOutages(),
      auditEntry,
      auditLog: this.db.outageAuditLog,
    };
  }

  async reopenOutage(id, admin) {
    await this.ensureReady();
    const existing = this.db.outages.find((o) => o.id === id);
    if (!existing) throw new Error('Outage not found.');
    const now = new Date().toISOString();
    const authorLabel = `${admin.fullName}${admin.role ? ` · ${admin.role}` : ''}`;
    const msg = 'Outage reopened by administrator after detecting recurring impact.';
    existing.status = 'active';
    existing.stage = 'investigating';
    existing.statusMessage = msg;
    existing.author = authorLabel;
    existing.adminId = admin.id;
    existing.updatedAt = now;
    existing.resolvedAt = null;
    existing.updates.unshift({
      id: `upd-${Date.now()}`,
      stage: 'investigating',
      message: msg,
      author: authorLabel,
      adminId: admin.id,
      timestamp: now,
    });
    this.#save();
    const auditEntry = await this.#logOutageAudit('REOPEN', existing, admin);
    return {
      outage: existing,
      outages: this.#sortedOutages(),
      auditEntry,
      auditLog: this.db.outageAuditLog,
    };
  }

  async deleteOutage(id, admin) {
    await this.ensureReady();
    const idx = this.db.outages.findIndex((o) => o.id === id);
    if (idx === -1) throw new Error('Outage not found.');
    const [removed] = this.db.outages.splice(idx, 1);
    this.#save();
    const auditEntry = await this.#logOutageAudit('DELETE', removed, admin);
    return {
      ok: true,
      outages: this.#sortedOutages(),
      auditEntry,
      auditLog: this.db.outageAuditLog,
    };
  }

  async resetDemo(admin) {
    await this.ensureReady();
    this.db.outages = createSeedOutages();
    this.#save();
    const auditEntry = await this.#logOutageAudit(
      'RESET_DEMO',
      {
        id: 'SYSTEM',
        title: 'Restored sample outages',
        severity: 'minor',
        stage: 'monitoring',
        status: 'active',
        services: ['All Systems'],
        statusMessage: 'Demo dataset restored by administrator.',
      },
      admin
    );
    return {
      outages: this.#sortedOutages(),
      auditEntry,
      auditLog: this.db.outageAuditLog,
    };
  }

  // ---- ID Admin Workspace ----
  #accountsPayload() {
    return {
      admins: this.db.admins.map((a) => this.#publicAccount(a, 'admin')),
      idAdmins: this.db.idAdmins.map((a) => this.#publicAccount(a, 'id-admin')),
      auditLog: this.db.idAdminAuditLog,
      sheets: STATIC_SHEET_URLS,
    };
  }

  #isIdTaken(candidateId, ignoreType = null, ignoreIdx = -1) {
    const u = candidateId.toUpperCase();
    const inAdmins = this.db.admins.some(
      (a, i) => !(ignoreType === 'admin' && i === ignoreIdx) && a.id.toUpperCase() === u
    );
    const inIdAdmins = this.db.idAdmins.some(
      (a, i) => !(ignoreType === 'id-admin' && i === ignoreIdx) && a.id.toUpperCase() === u
    );
    return inAdmins || inIdAdmins;
  }

  async #logIdAdminAudit(action, record, prevId, passwordEvent, performedBy) {
    const entry = {
      logId: this.#nextLogId('IAM'),
      timestamp: new Date().toISOString(),
      action,
      adminId: record.id,
      previousAdminId: prevId || '-',
      fullName: record.fullName,
      role: record.role,
      accountStatus: record.status,
      passwordEvent,
      performedBy: `${performedBy.id} (${performedBy.fullName})`,
      sheetSynced: false,
    };
    const res = await sendToAppsScriptWebhook('id-admin', [
      entry.timestamp,
      entry.logId,
      entry.action,
      entry.adminId,
      entry.previousAdminId,
      entry.fullName,
      entry.role,
      entry.accountStatus,
      entry.passwordEvent,
      entry.performedBy,
    ]);
    entry.sheetSynced = Boolean(res.synced);
    this.db.idAdminAuditLog.unshift(entry);
    this.#save();
    return entry;
  }

  async getIdAdminWorkspace() {
    await this.ensureReady();
    return this.#accountsPayload();
  }

  async createAccount(payload, performedBy) {
    await this.ensureReady();
    const accountType = payload.accountType === 'id-admin' ? 'id-admin' : 'admin';
    const adminId = String(payload.adminId || '').trim().toUpperCase();
    if (this.#isIdTaken(adminId)) {
      throw new Error(`ID "${adminId}" is already assigned.`);
    }
    const now = new Date().toISOString();
    const creds = await hashPasswordWeb(payload.password);
    const record = {
      id: adminId,
      fullName: payload.fullName.trim(),
      role: payload.role?.trim() || (accountType === 'id-admin' ? 'ID Administrator' : 'Outage Admin'),
      status: payload.status === 'suspended' ? 'suspended' : 'active',
      ...creds,
      createdAt: now,
      updatedAt: now,
      passwordUpdatedAt: now,
    };
    if (accountType === 'id-admin') this.db.idAdmins.unshift(record);
    else this.db.admins.unshift(record);
    this.#save();

    const auditEntry = await this.#logIdAdminAudit(
      accountType === 'id-admin' ? 'ADD_ID_ADMIN' : 'ADD_ADMIN',
      {
        ...record,
        role: `${accountType === 'id-admin' ? '[ID Admin]' : '[Outage Admin]'} ${record.role}`,
      },
      '-',
      `Password assigned (masked · fp:${creds.fingerprint})`,
      performedBy
    );

    return {
      admin: this.#publicAccount(record, accountType),
      ...this.#accountsPayload(),
      auditEntry,
    };
  }

  async updateAccount(currentId, payload, performedBy) {
    await this.ensureReady();
    const accountType = payload.accountType === 'id-admin' ? 'id-admin' : 'admin';
    const list = accountType === 'id-admin' ? this.db.idAdmins : this.db.admins;
    const idx = list.findIndex((a) => a.id.toUpperCase() === currentId.toUpperCase());
    if (idx === -1) throw new Error('Account not found.');

    const existing = list[idx];
    const prevId = existing.id;
    const nextId = payload.newAdminId ? payload.newAdminId.trim().toUpperCase() : existing.id;
    if (nextId !== prevId && this.#isIdTaken(nextId, accountType, idx)) {
      throw new Error(`ID "${nextId}" is already in use.`);
    }

    const nextStatus =
      payload.status === 'suspended' || payload.status === 'active'
        ? payload.status
        : existing.status;

    if (accountType === 'id-admin' && nextStatus === 'suspended') {
      if (existing.id.toUpperCase() === performedBy.id.toUpperCase()) {
        throw new Error('You cannot suspend your own currently signed-in ID Admin account.');
      }
      const otherActive = this.db.idAdmins.filter(
        (a) => a.id !== existing.id && a.status === 'active'
      ).length;
      if (otherActive < 1) {
        throw new Error('At least one active ID Admin must remain to prevent lockout.');
      }
    }

    const idChanged = nextId !== prevId;
    const pwChanged = Boolean(payload.password);
    const statusChanged = nextStatus !== existing.status;
    const now = new Date().toISOString();

    existing.id = nextId;
    if (payload.fullName !== undefined) existing.fullName = payload.fullName.trim() || existing.fullName;
    if (payload.role !== undefined) existing.role = payload.role.trim() || existing.role;
    existing.status = nextStatus;
    existing.updatedAt = now;

    let passwordEvent = 'Unchanged';
    if (pwChanged) {
      const creds = await hashPasswordWeb(payload.password);
      existing.salt = creds.salt;
      existing.hash = creds.hash;
      existing.fingerprint = creds.fingerprint;
      existing.passwordUpdatedAt = now;
      passwordEvent = `Password changed (masked · fp:${creds.fingerprint})`;
    }
    this.#save();

    const isId = accountType === 'id-admin';
    const prefix = isId ? 'ID_ADMIN_' : '';
    let action = isId ? 'UPDATE_ID_ADMIN' : 'UPDATE_ADMIN';
    if (idChanged && pwChanged) action = `${prefix}CHANGE_ID_AND_PASSWORD`;
    else if (idChanged) action = `${prefix}CHANGE_ID`;
    else if (pwChanged) action = `${prefix}CHANGE_PASSWORD`;
    else if (statusChanged) {
      action =
        nextStatus === 'active'
          ? isId
            ? 'ACTIVATE_ID_ADMIN'
            : 'ACTIVATE_ADMIN'
          : isId
            ? 'SUSPEND_ID_ADMIN'
            : 'SUSPEND_ADMIN';
    }

    const auditEntry = await this.#logIdAdminAudit(
      action,
      { ...existing, role: `${isId ? '[ID Admin]' : '[Outage Admin]'} ${existing.role}` },
      idChanged ? prevId : '-',
      passwordEvent,
      performedBy
    );

    const currentIdAdmin =
      isId && prevId.toUpperCase() === performedBy.id.toUpperCase()
        ? this.#publicAccount(existing, 'id-admin')
        : null;

    return {
      admin: this.#publicAccount(existing, accountType),
      currentIdAdmin,
      ...this.#accountsPayload(),
      auditEntry,
    };
  }

  async deleteAccount(targetId, accountType, performedBy) {
    await this.ensureReady();
    const isId = accountType === 'id-admin';
    const list = isId ? this.db.idAdmins : this.db.admins;
    const idx = list.findIndex((a) => a.id.toUpperCase() === targetId.toUpperCase());
    if (idx === -1) throw new Error('Account not found.');

    const target = list[idx];
    if (isId) {
      if (target.id.toUpperCase() === performedBy.id.toUpperCase()) {
        throw new Error('You cannot remove your own currently signed-in ID Admin account.');
      }
      const remaining = this.db.idAdmins.filter(
        (a) => a.id !== target.id && a.status === 'active'
      ).length;
      if (remaining < 1) {
        throw new Error('At least one active ID Admin must remain to prevent lockout.');
      }
    }

    const [removed] = list.splice(idx, 1);
    this.#save();

    const auditEntry = await this.#logIdAdminAudit(
      isId ? 'REMOVE_ID_ADMIN' : 'REMOVE_ADMIN',
      { ...removed, role: `${isId ? '[ID Admin]' : '[Outage Admin]'} ${removed.role}` },
      '-',
      'Credentials revoked',
      performedBy
    );

    return {
      ok: true,
      ...this.#accountsPayload(),
      auditEntry,
    };
  }
}

export const localFallback = new LocalFallbackEngine();
