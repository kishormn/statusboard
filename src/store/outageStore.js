/**
 * Dual-Mode Reactive Store for StatusBoard
 * - Server Mode (local dev / Node server): talks to /api/* with live gsheets CLI logging
 * - Static Mode (GitHub Pages): seamlessly falls back to LocalFallbackEngine (localStorage +
 *   Web Crypto SHA-256 auth + optional Google Apps Script webhook logging)
 */

import {
  getConfiguredWebhookUrl,
  localFallback,
  setConfiguredWebhookUrl,
  testAppsScriptWebhook,
} from './localFallbackEngine.js';

const SUBS_KEY = 'statusboard.subscriptions.v1';
const ADMIN_TOKEN_KEY = 'statusboard.admin.token.v1';
const ID_ADMIN_TOKEN_KEY = 'statusboard.idadmin.token.v1';
const CHANNEL_NAME = 'statusboard-live-sync';

export const DEFAULT_SERVICES = [
  'API Gateway',
  'Checkout & Payments',
  'Auth & SSO',
  'Realtime Sync',
  'Customer Portal',
  'Webhook Delivery',
  'Search Index',
];

export const STAGES = ['investigating', 'identified', 'monitoring', 'resolved'];

export const SEVERITY_RANK = {
  operational: 0,
  minor: 1,
  major: 2,
  critical: 3,
};

async function apiFetch(url, { method = 'GET', body, tokenHeader, token } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (tokenHeader && token) headers[tokenHeader] = token;

  const res = await fetch(url, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`);
    err.status = res.status;
    throw err;
  }
  return data;
}

class OutageStore {
  constructor() {
    this.mode = 'server'; // auto-detected on init(): 'server' | 'static'
    this.listeners = new Set();
    this.outages = [];
    this.outageAuditLog = [];
    this.admins = [];
    this.idAdmins = [];
    this.idAdminAuditLog = [];
    this.sheets = {
      outageAuditUrl: '',
      idAdminUrl: '',
    };
    this.lastSyncedAt = new Date().toISOString();

    this.adminToken = sessionStorage.getItem(ADMIN_TOKEN_KEY) || '';
    this.adminUser = null;
    this.idAdminToken = sessionStorage.getItem(ID_ADMIN_TOKEN_KEY) || '';
    this.idAdminUser = null;
    this.subscriptions = this.#loadSubscriptions();

    if ('BroadcastChannel' in window) {
      this.channel = new BroadcastChannel(CHANNEL_NAME);
      this.channel.onmessage = (event) => {
        if (event.data?.type === 'REFRESH_PUBLIC') {
          this.loadPublicStatus({ silent: false, summary: event.data.summary });
        }
      };
    }
  }

  #loadSubscriptions() {
    try {
      const raw = localStorage.getItem(SUBS_KEY);
      if (raw) return new Set(JSON.parse(raw));
    } catch {
      // ignore
    }
    return new Set();
  }

  #notify(meta = {}) {
    for (const listener of this.listeners) {
      listener(this.outages, meta);
    }
  }

  #broadcast(summary = '') {
    if (this.channel) {
      this.channel.postMessage({ type: 'REFRESH_PUBLIC', summary });
    }
  }

  subscribe(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  isStaticMode() {
    return this.mode === 'static';
  }

  getWebhookUrl() {
    return getConfiguredWebhookUrl();
  }

  setWebhookUrl(url) {
    setConfiguredWebhookUrl(url);
    this.#notify({ source: 'config' });
  }

  isSheetConnected() {
    if (this.mode === 'server') return true;
    return Boolean(this.getWebhookUrl());
  }

  async testAndSaveWebhookUrl(url) {
    await testAppsScriptWebhook(url);
    this.setWebhookUrl(url);
    return true;
  }

  async #detectBackend() {
    try {
      const res = await fetch('/api/health', { cache: 'no-store' });
      const contentType = res.headers.get('content-type') || '';
      if (res.ok && contentType.includes('application/json')) {
        const json = await res.json();
        if (json?.ok) {
          this.mode = 'server';
          return;
        }
      }
    } catch {
      // No Node backend reachable (e.g., GitHub Pages)
    }
    this.mode = 'static';
  }

  async init() {
    await this.#detectBackend();
    await this.loadPublicStatus({ silent: true });

    if (this.adminToken) {
      try {
        if (this.mode === 'static') {
          const verified = await localFallback.verifyAdminToken(this.adminToken);
          if (!verified) throw new Error('expired');
          this.adminUser = verified;
        } else {
          const res = await apiFetch('/api/auth/admin/me', {
            tokenHeader: 'x-admin-token',
            token: this.adminToken,
          });
          this.adminUser = res.admin;
          if (res.sheets) this.sheets = res.sheets;
        }
        await this.loadAdminWorkspace();
      } catch {
        this.clearAdminSession();
      }
    }

    if (this.idAdminToken) {
      try {
        if (this.mode === 'static') {
          const verified = await localFallback.verifyIdAdminToken(this.idAdminToken);
          if (!verified) throw new Error('expired');
          this.idAdminUser = verified;
        } else {
          const res = await apiFetch('/api/auth/id-admin/me', {
            tokenHeader: 'x-idadmin-token',
            token: this.idAdminToken,
          });
          this.idAdminUser = res.idAdmin;
          if (res.sheets) this.sheets = res.sheets;
        }
        await this.loadIdAdminWorkspace();
      } catch {
        this.clearIdAdminSession();
      }
    }

    this.#notify({ source: 'init' });
  }

  async loadPublicStatus({ silent = false, summary = '' } = {}) {
    const data =
      this.mode === 'static'
        ? await localFallback.getPublicStatus()
        : await apiFetch('/api/public/status');
    this.outages = data.outages || [];
    if (data.sheets) this.sheets = data.sheets;
    this.lastSyncedAt = data.syncedAt || new Date().toISOString();
    if (!silent) {
      this.#notify({ source: summary ? 'remote' : 'sync', summary });
    }
    return this.outages;
  }

  // ========================================================================
  // Outage Queries (Page 1 & Page 2)
  // ========================================================================
  getAll() {
    return [...this.outages];
  }

  getActive() {
    return this.outages.filter((item) => item.status === 'active');
  }

  getResolved() {
    return this.outages.filter((item) => item.status === 'resolved');
  }

  getById(id) {
    return this.outages.find((item) => item.id === id) || null;
  }

  getOverallHealth() {
    const active = this.getActive();
    if (active.length === 0) return 'operational';
    return active.reduce((worst, item) => {
      return SEVERITY_RANK[item.severity] > SEVERITY_RANK[worst] ? item.severity : worst;
    }, 'minor');
  }

  getServiceHealthMap() {
    const known = new Set(DEFAULT_SERVICES);
    for (const o of this.outages) {
      for (const s of o.services || []) known.add(s);
    }

    const map = new Map();
    for (const svc of known) {
      map.set(svc, { name: svc, status: 'operational', activeCount: 0 });
    }

    for (const o of this.getActive()) {
      for (const svc of o.services || []) {
        const entry = map.get(svc) || { name: svc, status: 'operational', activeCount: 0 };
        entry.activeCount += 1;
        if (SEVERITY_RANK[o.severity] > SEVERITY_RANK[entry.status]) {
          entry.status = o.severity;
        }
        map.set(svc, entry);
      }
    }

    return [...map.values()].sort((a, b) => {
      const diff = SEVERITY_RANK[b.status] - SEVERITY_RANK[a.status];
      if (diff !== 0) return diff;
      return a.name.localeCompare(b.name);
    });
  }

  getAllServiceNames() {
    const set = new Set(DEFAULT_SERVICES);
    for (const o of this.outages) {
      for (const s of o.services || []) set.add(s);
    }
    return [...set];
  }

  isSubscribed(id) {
    return this.subscriptions.has(id);
  }

  toggleSubscription(id) {
    if (this.subscriptions.has(id)) this.subscriptions.delete(id);
    else this.subscriptions.add(id);
    try {
      localStorage.setItem(SUBS_KEY, JSON.stringify([...this.subscriptions]));
    } catch {
      // ignore
    }
    return this.subscriptions.has(id);
  }

  // ========================================================================
  // Page 2: Outage Admin Auth & Mutations
  // ========================================================================
  isAdminSignedIn() {
    return Boolean(this.adminToken && this.adminUser);
  }

  clearAdminSession() {
    this.adminToken = '';
    this.adminUser = null;
    this.outageAuditLog = [];
    sessionStorage.removeItem(ADMIN_TOKEN_KEY);
  }

  async loginAdmin(adminId, password) {
    const res =
      this.mode === 'static'
        ? await localFallback.loginAdmin(adminId, password)
        : await apiFetch('/api/auth/admin/login', {
            method: 'POST',
            body: { adminId, password },
          });
    this.adminToken = res.token;
    this.adminUser = res.admin;
    if (res.sheets) this.sheets = res.sheets;
    sessionStorage.setItem(ADMIN_TOKEN_KEY, res.token);
    await this.loadAdminWorkspace();
    this.#notify({ source: 'auth' });
    return res.admin;
  }

  async logoutAdmin() {
    if (this.mode === 'server' && this.adminToken) {
      await apiFetch('/api/auth/admin/logout', {
        method: 'POST',
        tokenHeader: 'x-admin-token',
        token: this.adminToken,
      }).catch(() => {});
    }
    this.clearAdminSession();
    this.#notify({ source: 'auth' });
  }

  async loadAdminWorkspace() {
    if (!this.adminToken) return;
    try {
      const data =
        this.mode === 'static'
          ? await localFallback.getAdminWorkspace()
          : await apiFetch('/api/admin/outages', {
              tokenHeader: 'x-admin-token',
              token: this.adminToken,
            });
      this.outages = data.outages || [];
      this.outageAuditLog = data.auditLog || [];
      if (data.sheets) this.sheets = data.sheets;
      this.lastSyncedAt = new Date().toISOString();
    } catch (err) {
      if (err.status === 401) {
        this.clearAdminSession();
        this.#notify({ source: 'auth' });
      }
      throw err;
    }
  }

  async #finalizeAdminMutation(data, broadcastMsg) {
    if (data.outages) this.outages = data.outages;
    if (data.auditLog) this.outageAuditLog = data.auditLog;
    this.lastSyncedAt = new Date().toISOString();
    this.#broadcast(broadcastMsg);
    this.#notify({ source: 'local' });
    return data;
  }

  async #adminMutate(url, method, body, broadcastMsg, staticFn) {
    try {
      const data =
        this.mode === 'static'
          ? await staticFn()
          : await apiFetch(url, {
              method,
              body,
              tokenHeader: 'x-admin-token',
              token: this.adminToken,
            });
      return this.#finalizeAdminMutation(data, broadcastMsg);
    } catch (err) {
      if (err.status === 401) {
        this.clearAdminSession();
        this.#notify({ source: 'auth' });
      }
      throw err;
    }
  }

  addOutage(payload) {
    return this.#adminMutate(
      '/api/admin/outages',
      'POST',
      payload,
      `New outage: ${payload.title}`,
      () => localFallback.addOutage(payload, this.adminUser)
    );
  }

  editOutage(id, payload) {
    return this.#adminMutate(
      `/api/admin/outages/${encodeURIComponent(id)}`,
      'PATCH',
      payload,
      `Updated ${id}`,
      () => localFallback.editOutage(id, payload, this.adminUser)
    );
  }

  advanceStage(id, stage) {
    return this.#adminMutate(
      `/api/admin/outages/${encodeURIComponent(id)}/stage`,
      'POST',
      { stage },
      `${id} moved to ${stage}`,
      () => localFallback.advanceStage(id, stage, this.adminUser)
    );
  }

  closeOutage(id, resolutionMessage) {
    return this.#adminMutate(
      `/api/admin/outages/${encodeURIComponent(id)}/close`,
      'POST',
      { resolutionMessage },
      `Resolved ${id}`,
      () => localFallback.closeOutage(id, resolutionMessage, this.adminUser)
    );
  }

  reopenOutage(id) {
    return this.#adminMutate(
      `/api/admin/outages/${encodeURIComponent(id)}/reopen`,
      'POST',
      {},
      `Reopened ${id}`,
      () => localFallback.reopenOutage(id, this.adminUser)
    );
  }

  deleteOutage(id) {
    return this.#adminMutate(
      `/api/admin/outages/${encodeURIComponent(id)}`,
      'DELETE',
      undefined,
      `Deleted ${id}`,
      () => localFallback.deleteOutage(id, this.adminUser)
    );
  }

  resetDemoData() {
    return this.#adminMutate(
      '/api/admin/outages/reset',
      'POST',
      {},
      'Demo outages restored',
      () => localFallback.resetDemo(this.adminUser)
    );
  }

  // ========================================================================
  // Page 3: ID Admin Console Auth & Account Management
  // ========================================================================
  isIdAdminSignedIn() {
    return Boolean(this.idAdminToken && this.idAdminUser);
  }

  clearIdAdminSession() {
    this.idAdminToken = '';
    this.idAdminUser = null;
    this.admins = [];
    this.idAdmins = [];
    this.idAdminAuditLog = [];
    sessionStorage.removeItem(ID_ADMIN_TOKEN_KEY);
  }

  async loginIdAdmin(adminId, password) {
    const res =
      this.mode === 'static'
        ? await localFallback.loginIdAdmin(adminId, password)
        : await apiFetch('/api/auth/id-admin/login', {
            method: 'POST',
            body: { adminId, password },
          });
    this.idAdminToken = res.token;
    this.idAdminUser = res.idAdmin;
    if (res.sheets) this.sheets = res.sheets;
    sessionStorage.setItem(ID_ADMIN_TOKEN_KEY, res.token);
    await this.loadIdAdminWorkspace();
    this.#notify({ source: 'id-auth' });
    return res.idAdmin;
  }

  async logoutIdAdmin() {
    if (this.mode === 'server' && this.idAdminToken) {
      await apiFetch('/api/auth/id-admin/logout', {
        method: 'POST',
        tokenHeader: 'x-idadmin-token',
        token: this.idAdminToken,
      }).catch(() => {});
    }
    this.clearIdAdminSession();
    this.#notify({ source: 'id-auth' });
  }

  async loadIdAdminWorkspace() {
    if (!this.idAdminToken) return;
    try {
      const data =
        this.mode === 'static'
          ? await localFallback.getIdAdminWorkspace()
          : await apiFetch('/api/id-admin/admins', {
              tokenHeader: 'x-idadmin-token',
              token: this.idAdminToken,
            });
      this.admins = data.admins || [];
      this.idAdmins = data.idAdmins || [];
      this.idAdminAuditLog = data.auditLog || [];
      if (data.sheets) this.sheets = data.sheets;
    } catch (err) {
      if (err.status === 401) {
        this.clearIdAdminSession();
        this.#notify({ source: 'id-auth' });
      }
      throw err;
    }
  }

  getAllManagedAccounts() {
    return [...(this.idAdmins || []), ...(this.admins || [])];
  }

  findManagedAccount(id, accountType = '') {
    if (accountType === 'id-admin') {
      return (this.idAdmins || []).find((a) => a.id === id) || null;
    }
    if (accountType === 'admin') {
      return (this.admins || []).find((a) => a.id === id) || null;
    }
    return this.getAllManagedAccounts().find((a) => a.id === id) || null;
  }

  async #idAdminMutate(url, method, body, staticFn) {
    try {
      const data =
        this.mode === 'static'
          ? await staticFn()
          : await apiFetch(url, {
              method,
              body,
              tokenHeader: 'x-idadmin-token',
              token: this.idAdminToken,
            });
      if (data.admins) this.admins = data.admins;
      if (data.idAdmins) this.idAdmins = data.idAdmins;
      if (data.currentIdAdmin) {
        this.idAdminUser = data.currentIdAdmin;
        if (this.mode === 'static') {
          this.idAdminToken = `static-idadmin:${data.currentIdAdmin.id}`;
          sessionStorage.setItem(ID_ADMIN_TOKEN_KEY, this.idAdminToken);
        }
      }
      if (data.auditLog) this.idAdminAuditLog = data.auditLog;
      this.#notify({ source: 'id-local' });
      return data;
    } catch (err) {
      if (err.status === 401) {
        this.clearIdAdminSession();
        this.#notify({ source: 'id-auth' });
      }
      throw err;
    }
  }

  createAdminAccount(payload) {
    return this.#idAdminMutate('/api/id-admin/admins', 'POST', payload, () =>
      localFallback.createAccount(payload, this.idAdminUser)
    );
  }

  updateAdminAccount(currentAdminId, payload) {
    return this.#idAdminMutate(
      `/api/id-admin/admins/${encodeURIComponent(currentAdminId)}`,
      'PATCH',
      payload,
      () => localFallback.updateAccount(currentAdminId, payload, this.idAdminUser)
    );
  }

  deleteAdminAccount(adminId, accountType = 'admin') {
    const query = accountType ? `?type=${encodeURIComponent(accountType)}` : '';
    return this.#idAdminMutate(
      `/api/id-admin/admins/${encodeURIComponent(adminId)}${query}`,
      'DELETE',
      undefined,
      () => localFallback.deleteAccount(adminId, accountType, this.idAdminUser)
    );
  }
}

export const outageStore = new OutageStore();
