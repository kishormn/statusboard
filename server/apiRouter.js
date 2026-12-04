import { db, createSeedOutages, hashPassword, verifyPassword } from './db.js';
import { getSheetUrls } from './config.js';
import { logIdAdminEventToSheet, logOutageEventToSheet } from './sheetsLogger.js';

function sendJson(res, statusCode, payload) {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(payload));
}

async function readJsonBody(req) {
  const chunks = [];
  for await (const chunk of req) {
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8');
  if (!raw.trim()) return {};
  try {
    return JSON.parse(raw);
  } catch {
    return {};
  }
}

function getToken(req, headerName) {
  const val = req.headers[headerName];
  return typeof val === 'string' ? val.trim() : '';
}

function requireAdmin(req, res) {
  const session = db.getSession('admin', getToken(req, 'x-admin-token'));
  if (!session) {
    sendJson(res, 401, { error: 'Admin sign-in required.' });
    return null;
  }
  return session;
}

function requireIdAdmin(req, res) {
  const session = db.getSession('idAdmin', getToken(req, 'x-idadmin-token'));
  if (!session) {
    sendJson(res, 401, { error: 'ID Admin sign-in required.' });
    return null;
  }
  return session;
}

async function appendOutageAudit({ action, outage, admin }) {
  const entry = {
    logId: db.nextLogId('OUT'),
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
    sheetError: null,
  };

  const result = await logOutageEventToSheet(entry);
  entry.sheetSynced = Boolean(result.synced);
  entry.sheetError = result.error || null;
  db.recordOutageAudit(entry);
  return entry;
}

async function appendIdAdminAudit({
  action,
  adminRecord,
  previousAdminId = '',
  passwordEvent = 'Unchanged',
  performedBy,
}) {
  const entry = {
    logId: db.nextLogId('IAM'),
    timestamp: new Date().toISOString(),
    action,
    adminId: adminRecord.id,
    previousAdminId: previousAdminId || '-',
    fullName: adminRecord.fullName,
    role: adminRecord.role || 'Outage Admin',
    accountStatus: adminRecord.status,
    passwordEvent,
    performedBy: `${performedBy.id} (${performedBy.fullName})`,
    sheetSynced: false,
    sheetError: null,
  };

  const result = await logIdAdminEventToSheet(entry);
  entry.sheetSynced = Boolean(result.synced);
  entry.sheetError = result.error || null;
  db.recordIdAdminAudit(entry);
  return entry;
}

/**
 * Handles all /api/* requests. Returns true if handled, false otherwise.
 */
export async function handleApiRequest(req, res) {
  const url = new URL(req.url || '/', 'http://localhost');
  if (!url.pathname.startsWith('/api/')) return false;

  const method = (req.method || 'GET').toUpperCase();
  const path = url.pathname;

  try {
    // ---- Health & Sheet Links ----
    if (method === 'GET' && path === '/api/health') {
      sendJson(res, 200, { ok: true, sheets: getSheetUrls() });
      return true;
    }

    // ---- Public Status Page Data ----
    if (method === 'GET' && path === '/api/public/status') {
      sendJson(res, 200, {
        outages: db.getSortedOutages(),
        sheets: getSheetUrls(),
        syncedAt: new Date().toISOString(),
      });
      return true;
    }

    // ======================================================================
    // ADMIN AUTHENTICATION (Page 2)
    // ======================================================================
    if (method === 'POST' && path === '/api/auth/admin/login') {
      const body = await readJsonBody(req);
      const adminId = String(body.adminId || '').trim().toUpperCase();
      const password = String(body.password || '');

      const account = db.data.admins.find((a) => a.id.toUpperCase() === adminId);
      if (!account || !verifyPassword(password, account)) {
        sendJson(res, 401, { error: 'Invalid Admin ID or password.' });
        return true;
      }
      if (account.status !== 'active') {
        sendJson(res, 403, {
          error: 'This Admin ID is currently suspended. Contact your ID Admin.',
        });
        return true;
      }

      const token = db.createSession('admin', account);
      sendJson(res, 200, {
        token,
        admin: db.publicAdminRecord(account),
        sheets: getSheetUrls(),
      });
      return true;
    }

    if (method === 'POST' && path === '/api/auth/admin/logout') {
      db.revokeSession('admin', getToken(req, 'x-admin-token'));
      sendJson(res, 200, { ok: true });
      return true;
    }

    if (method === 'GET' && path === '/api/auth/admin/me') {
      const session = db.getSession('admin', getToken(req, 'x-admin-token'));
      if (!session) {
        sendJson(res, 401, { authenticated: false });
        return true;
      }
      sendJson(res, 200, { authenticated: true, admin: session, sheets: getSheetUrls() });
      return true;
    }

    // ======================================================================
    // ID ADMIN AUTHENTICATION (Page 3)
    // ======================================================================
    if (method === 'POST' && path === '/api/auth/id-admin/login') {
      const body = await readJsonBody(req);
      const adminId = String(body.adminId || '').trim().toUpperCase();
      const password = String(body.password || '');

      const account = db.data.idAdmins.find((a) => a.id.toUpperCase() === adminId);
      if (!account || !verifyPassword(password, account)) {
        sendJson(res, 401, { error: 'Invalid ID Admin credentials.' });
        return true;
      }
      if (account.status !== 'active') {
        sendJson(res, 403, { error: 'This ID Admin account is currently suspended.' });
        return true;
      }

      const token = db.createSession('idAdmin', account);
      sendJson(res, 200, {
        token,
        idAdmin: { id: account.id, fullName: account.fullName, role: account.role },
        sheets: getSheetUrls(),
      });
      return true;
    }

    if (method === 'POST' && path === '/api/auth/id-admin/logout') {
      db.revokeSession('idAdmin', getToken(req, 'x-idadmin-token'));
      sendJson(res, 200, { ok: true });
      return true;
    }

    if (method === 'GET' && path === '/api/auth/id-admin/me') {
      const session = db.getSession('idAdmin', getToken(req, 'x-idadmin-token'));
      if (!session) {
        sendJson(res, 401, { authenticated: false });
        return true;
      }
      sendJson(res, 200, { authenticated: true, idAdmin: session, sheets: getSheetUrls() });
      return true;
    }

    // ======================================================================
    // OUTAGE ADMIN CONSOLE ENDPOINTS (Authenticated + Logged to Google Sheet)
    // ======================================================================
    if (method === 'GET' && path === '/api/admin/outages') {
      const admin = requireAdmin(req, res);
      if (!admin) return true;
      sendJson(res, 200, {
        outages: db.getSortedOutages(),
        auditLog: db.data.outageAuditLog,
        sheets: getSheetUrls(),
      });
      return true;
    }

    if (method === 'POST' && path === '/api/admin/outages') {
      const admin = requireAdmin(req, res);
      if (!admin) return true;
      const body = await readJsonBody(req);

      const title = String(body.title || '').trim();
      const statusMessage = String(body.statusMessage || '').trim();
      const services = Array.isArray(body.services) ? body.services.filter(Boolean) : [];
      const severity = ['minor', 'major', 'critical'].includes(body.severity)
        ? body.severity
        : 'major';
      const stage = ['investigating', 'identified', 'monitoring'].includes(body.stage)
        ? body.stage
        : 'investigating';

      if (title.length < 4 || statusMessage.length < 10 || services.length === 0) {
        sendJson(res, 400, { error: 'Title, status update, and at least one system are required.' });
        return true;
      }

      const now = new Date().toISOString();
      const authorLabel =
        String(body.author || '').trim() ||
        `${admin.fullName}${admin.role ? ` · ${admin.role}` : ''}`;

      const incident = {
        id: db.nextOutageId(),
        title,
        severity,
        stage,
        status: 'active',
        services,
        statusMessage,
        author: authorLabel,
        adminId: admin.id,
        createdAt: now,
        updatedAt: now,
        resolvedAt: null,
        updates: [
          {
            id: `upd-${Date.now()}`,
            stage,
            message: statusMessage,
            author: authorLabel,
            adminId: admin.id,
            timestamp: now,
          },
        ],
      };

      db.data.outages.unshift(incident);
      db.save();

      const auditEntry = await appendOutageAudit({ action: 'CREATE', outage: incident, admin });
      sendJson(res, 201, {
        outage: incident,
        outages: db.getSortedOutages(),
        auditEntry,
        auditLog: db.data.outageAuditLog,
      });
      return true;
    }

    if (method === 'POST' && path === '/api/admin/outages/reset') {
      const admin = requireAdmin(req, res);
      if (!admin) return true;

      db.data.outages = createSeedOutages();
      db.save();

      const auditEntry = await appendOutageAudit({
        action: 'RESET_DEMO',
        outage: {
          id: 'SYSTEM',
          title: 'Restored sample outages',
          severity: 'minor',
          stage: 'monitoring',
          status: 'active',
          services: ['All Systems'],
          statusMessage: 'Demo dataset restored by administrator.',
        },
        admin,
      });

      sendJson(res, 200, {
        outages: db.getSortedOutages(),
        auditEntry,
        auditLog: db.data.outageAuditLog,
      });
      return true;
    }

    const outageStageMatch = path.match(/^\/api\/admin\/outages\/([^/]+)\/stage$/);
    if (method === 'POST' && outageStageMatch) {
      const admin = requireAdmin(req, res);
      if (!admin) return true;

      const id = decodeURIComponent(outageStageMatch[1]);
      const existing = db.data.outages.find((o) => o.id === id);
      if (!existing) {
        sendJson(res, 404, { error: 'Outage not found.' });
        return true;
      }

      const body = await readJsonBody(req);
      const newStage = ['investigating', 'identified', 'monitoring'].includes(body.stage)
        ? body.stage
        : existing.stage;

      const stageMessages = {
        investigating: 'Returned to active investigation while verifying root cause.',
        identified: 'Root cause identified. Engineering is actively applying mitigation.',
        monitoring: 'Mitigation deployed. Monitoring system telemetry for full stability.',
      };

      const now = new Date().toISOString();
      const authorLabel = `${admin.fullName}${admin.role ? ` · ${admin.role}` : ''}`;
      const message = stageMessages[newStage] || existing.statusMessage;

      existing.stage = newStage;
      existing.statusMessage = message;
      existing.author = authorLabel;
      existing.adminId = admin.id;
      existing.updatedAt = now;
      existing.updates.unshift({
        id: `upd-${Date.now()}`,
        stage: newStage,
        message,
        author: authorLabel,
        adminId: admin.id,
        timestamp: now,
      });
      db.save();

      const auditEntry = await appendOutageAudit({
        action: 'STAGE_CHANGE',
        outage: existing,
        admin,
      });
      sendJson(res, 200, {
        outage: existing,
        outages: db.getSortedOutages(),
        auditEntry,
        auditLog: db.data.outageAuditLog,
      });
      return true;
    }

    const outageCloseMatch = path.match(/^\/api\/admin\/outages\/([^/]+)\/close$/);
    if (method === 'POST' && outageCloseMatch) {
      const admin = requireAdmin(req, res);
      if (!admin) return true;

      const id = decodeURIComponent(outageCloseMatch[1]);
      const existing = db.data.outages.find((o) => o.id === id);
      if (!existing) {
        sendJson(res, 404, { error: 'Outage not found.' });
        return true;
      }

      const body = await readJsonBody(req);
      const resolutionMessage =
        String(body.resolutionMessage || '').trim() ||
        'Service has been restored and all systems are operating normally.';
      const now = new Date().toISOString();
      const authorLabel = `${admin.fullName}${admin.role ? ` · ${admin.role}` : ''}`;

      existing.status = 'resolved';
      existing.stage = 'resolved';
      existing.statusMessage = resolutionMessage;
      existing.author = authorLabel;
      existing.adminId = admin.id;
      existing.updatedAt = now;
      existing.resolvedAt = now;
      existing.updates.unshift({
        id: `upd-${Date.now()}`,
        stage: 'resolved',
        message: resolutionMessage,
        author: authorLabel,
        adminId: admin.id,
        timestamp: now,
      });
      db.save();

      const auditEntry = await appendOutageAudit({ action: 'CLOSE', outage: existing, admin });
      sendJson(res, 200, {
        outage: existing,
        outages: db.getSortedOutages(),
        auditEntry,
        auditLog: db.data.outageAuditLog,
      });
      return true;
    }

    const outageReopenMatch = path.match(/^\/api\/admin\/outages\/([^/]+)\/reopen$/);
    if (method === 'POST' && outageReopenMatch) {
      const admin = requireAdmin(req, res);
      if (!admin) return true;

      const id = decodeURIComponent(outageReopenMatch[1]);
      const existing = db.data.outages.find((o) => o.id === id);
      if (!existing) {
        sendJson(res, 404, { error: 'Outage not found.' });
        return true;
      }

      const now = new Date().toISOString();
      const authorLabel = `${admin.fullName}${admin.role ? ` · ${admin.role}` : ''}`;
      const message = 'Outage reopened by administrator after detecting recurring impact.';

      existing.status = 'active';
      existing.stage = 'investigating';
      existing.statusMessage = message;
      existing.author = authorLabel;
      existing.adminId = admin.id;
      existing.updatedAt = now;
      existing.resolvedAt = null;
      existing.updates.unshift({
        id: `upd-${Date.now()}`,
        stage: 'investigating',
        message,
        author: authorLabel,
        adminId: admin.id,
        timestamp: now,
      });
      db.save();

      const auditEntry = await appendOutageAudit({ action: 'REOPEN', outage: existing, admin });
      sendJson(res, 200, {
        outage: existing,
        outages: db.getSortedOutages(),
        auditEntry,
        auditLog: db.data.outageAuditLog,
      });
      return true;
    }

    const outageItemMatch = path.match(/^\/api\/admin\/outages\/([^/]+)$/);
    if (outageItemMatch && (method === 'PATCH' || method === 'DELETE')) {
      const admin = requireAdmin(req, res);
      if (!admin) return true;

      const id = decodeURIComponent(outageItemMatch[1]);
      const idx = db.data.outages.findIndex((o) => o.id === id);
      if (idx === -1) {
        sendJson(res, 404, { error: 'Outage not found.' });
        return true;
      }

      if (method === 'DELETE') {
        const [removed] = db.data.outages.splice(idx, 1);
        db.save();
        const auditEntry = await appendOutageAudit({ action: 'DELETE', outage: removed, admin });
        sendJson(res, 200, {
          ok: true,
          outages: db.getSortedOutages(),
          auditEntry,
          auditLog: db.data.outageAuditLog,
        });
        return true;
      }

      // PATCH edit outage
      const body = await readJsonBody(req);
      const existing = db.data.outages[idx];
      const title = String(body.title ?? existing.title).trim();
      const statusMessage = String(body.statusMessage ?? existing.statusMessage).trim();
      const services = Array.isArray(body.services) ? body.services.filter(Boolean) : existing.services;
      const severity = ['minor', 'major', 'critical'].includes(body.severity)
        ? body.severity
        : existing.severity;
      const stage = ['investigating', 'identified', 'monitoring'].includes(body.stage)
        ? body.stage
        : existing.stage;
      const appendUpdate = body.appendUpdate !== false;
      const authorLabel =
        String(body.author || '').trim() ||
        `${admin.fullName}${admin.role ? ` · ${admin.role}` : ''}`;

      const now = new Date().toISOString();
      const changedMsgOrStage = statusMessage !== existing.statusMessage || stage !== existing.stage;

      if (appendUpdate && changedMsgOrStage) {
        existing.updates.unshift({
          id: `upd-${Date.now()}`,
          stage,
          message: statusMessage,
          author: authorLabel,
          adminId: admin.id,
          timestamp: now,
        });
      } else if (existing.updates.length > 0) {
        existing.updates[0] = {
          ...existing.updates[0],
          stage,
          message: statusMessage,
          author: authorLabel,
          adminId: admin.id,
          timestamp: now,
        };
      }

      existing.title = title;
      existing.severity = severity;
      existing.stage = stage;
      existing.services = services;
      existing.statusMessage = statusMessage;
      existing.author = authorLabel;
      existing.adminId = admin.id;
      existing.updatedAt = now;
      db.save();

      const auditEntry = await appendOutageAudit({ action: 'EDIT', outage: existing, admin });
      sendJson(res, 200, {
        outage: existing,
        outages: db.getSortedOutages(),
        auditEntry,
        auditLog: db.data.outageAuditLog,
      });
      return true;
    }

    // ======================================================================
    // ID ADMIN CONSOLE ENDPOINTS (Page 3 — Manage Outage Admins & ID Admins)
    // ======================================================================
    const listAllAccountsPayload = () => ({
      admins: db.data.admins.map((a) => db.publicAdminRecord(a, 'admin')),
      idAdmins: db.data.idAdmins.map((a) => db.publicAdminRecord(a, 'id-admin')),
      auditLog: db.data.idAdminAuditLog,
      sheets: getSheetUrls(),
    });

    const isIdTakenAnywhere = (candidateId, ignoreList = null, ignoreIndex = -1) => {
      const upper = candidateId.toUpperCase();
      const inAdmins = db.data.admins.some(
        (a, i) => !(ignoreList === 'admin' && i === ignoreIndex) && a.id.toUpperCase() === upper
      );
      const inIdAdmins = db.data.idAdmins.some(
        (a, i) => !(ignoreList === 'id-admin' && i === ignoreIndex) && a.id.toUpperCase() === upper
      );
      return inAdmins || inIdAdmins;
    };

    if (method === 'GET' && path === '/api/id-admin/admins') {
      const idAdmin = requireIdAdmin(req, res);
      if (!idAdmin) return true;
      sendJson(res, 200, listAllAccountsPayload());
      return true;
    }

    if (method === 'POST' && path === '/api/id-admin/admins') {
      const idAdmin = requireIdAdmin(req, res);
      if (!idAdmin) return true;

      const body = await readJsonBody(req);
      const accountType = body.accountType === 'id-admin' ? 'id-admin' : 'admin';
      const adminId = String(body.adminId || '').trim().toUpperCase();
      const fullName = String(body.fullName || '').trim();
      const defaultRole = accountType === 'id-admin' ? 'ID Administrator' : 'Outage Admin';
      const role = String(body.role || defaultRole).trim() || defaultRole;
      const password = String(body.password || '');
      const status = body.status === 'suspended' ? 'suspended' : 'active';

      if (!/^[A-Z0-9_-]{3,24}$/.test(adminId)) {
        sendJson(res, 400, {
          error: 'ID must be 3–24 characters using letters, numbers, hyphens, or underscores.',
        });
        return true;
      }
      if (fullName.length < 2) {
        sendJson(res, 400, { error: 'Please enter the administrator full name.' });
        return true;
      }
      if (password.length < 6) {
        sendJson(res, 400, { error: 'Assigned password must be at least 6 characters.' });
        return true;
      }
      if (isIdTakenAnywhere(adminId)) {
        sendJson(res, 409, { error: `ID "${adminId}" is already assigned.` });
        return true;
      }

      const now = new Date().toISOString();
      const creds = hashPassword(password);
      const record = {
        id: adminId,
        fullName,
        role,
        status,
        ...creds,
        createdAt: now,
        updatedAt: now,
        passwordUpdatedAt: now,
      };

      if (accountType === 'id-admin') {
        db.data.idAdmins.unshift(record);
      } else {
        db.data.admins.unshift(record);
      }
      db.save();

      const auditEntry = await appendIdAdminAudit({
        action: accountType === 'id-admin' ? 'ADD_ID_ADMIN' : 'ADD_ADMIN',
        adminRecord: {
          ...record,
          role: `${accountType === 'id-admin' ? '[ID Admin]' : '[Outage Admin]'} ${record.role}`,
        },
        passwordEvent: `Password assigned (masked · fp:${creds.fingerprint})`,
        performedBy: idAdmin,
      });

      sendJson(res, 201, {
        admin: db.publicAdminRecord(record, accountType),
        ...listAllAccountsPayload(),
        auditEntry,
      });
      return true;
    }

    const adminMatch = path.match(/^\/api\/id-admin\/admins\/([^/]+)$/);
    if (adminMatch && (method === 'PATCH' || method === 'DELETE')) {
      const idAdmin = requireIdAdmin(req, res);
      if (!idAdmin) return true;

      const currentToken = getToken(req, 'x-idadmin-token');
      const targetId = decodeURIComponent(adminMatch[1]).toUpperCase();
      const body = method === 'PATCH' ? await readJsonBody(req) : {};
      const hintType = body.accountType || url.searchParams.get('type') || '';

      let accountType = hintType === 'id-admin' ? 'id-admin' : hintType === 'admin' ? 'admin' : '';
      let idx = -1;

      if (accountType === 'id-admin' || !accountType) {
        idx = db.data.idAdmins.findIndex((a) => a.id.toUpperCase() === targetId);
        if (idx !== -1) accountType = 'id-admin';
      }
      if (idx === -1 && (accountType === 'admin' || !accountType)) {
        idx = db.data.admins.findIndex((a) => a.id.toUpperCase() === targetId);
        if (idx !== -1) accountType = 'admin';
      }

      if (idx === -1) {
        sendJson(res, 404, { error: 'Account not found.' });
        return true;
      }

      const collection = accountType === 'id-admin' ? db.data.idAdmins : db.data.admins;
      const isIdAdminTarget = accountType === 'id-admin';

      if (method === 'DELETE') {
        const target = collection[idx];
        if (isIdAdminTarget) {
          if (target.id.toUpperCase() === idAdmin.id.toUpperCase()) {
            sendJson(res, 400, {
              error: 'You cannot remove your own currently signed-in ID Admin account.',
            });
            return true;
          }
          const remainingActive = db.data.idAdmins.filter(
            (a) => a.id !== target.id && a.status === 'active'
          ).length;
          if (remainingActive < 1) {
            sendJson(res, 400, {
              error: 'At least one active ID Admin must remain to prevent lockout.',
            });
            return true;
          }
        }

        const [removed] = collection.splice(idx, 1);
        if (isIdAdminTarget) db.revokeIdAdminSessionsById(removed.id);
        else db.revokeAdminSessionsById(removed.id);
        db.save();

        const auditEntry = await appendIdAdminAudit({
          action: isIdAdminTarget ? 'REMOVE_ID_ADMIN' : 'REMOVE_ADMIN',
          adminRecord: {
            ...removed,
            role: `${isIdAdminTarget ? '[ID Admin]' : '[Outage Admin]'} ${removed.role}`,
          },
          passwordEvent: 'Credentials revoked',
          performedBy: idAdmin,
        });

        sendJson(res, 200, {
          ok: true,
          ...listAllAccountsPayload(),
          auditEntry,
        });
        return true;
      }

      // PATCH update ID / Password / Profile / Status
      const existing = collection[idx];
      const previousId = existing.id;

      const nextId = body.newAdminId
        ? String(body.newAdminId).trim().toUpperCase()
        : existing.id;
      const nextName =
        body.fullName !== undefined ? String(body.fullName).trim() : existing.fullName;
      const nextRole = body.role !== undefined ? String(body.role).trim() : existing.role;
      const nextStatus =
        body.status === 'suspended' || body.status === 'active' ? body.status : existing.status;
      const newPassword = body.password ? String(body.password) : '';

      if (!/^[A-Z0-9_-]{3,24}$/.test(nextId)) {
        sendJson(res, 400, {
          error: 'ID must be 3–24 characters using letters, numbers, hyphens, or underscores.',
        });
        return true;
      }
      if (nextId !== previousId && isIdTakenAnywhere(nextId, accountType, idx)) {
        sendJson(res, 409, { error: `ID "${nextId}" is already in use.` });
        return true;
      }
      if (newPassword && newPassword.length < 6) {
        sendJson(res, 400, { error: 'New password must be at least 6 characters.' });
        return true;
      }

      if (isIdAdminTarget && nextStatus === 'suspended') {
        if (existing.id.toUpperCase() === idAdmin.id.toUpperCase()) {
          sendJson(res, 400, {
            error: 'You cannot suspend your own currently signed-in ID Admin account.',
          });
          return true;
        }
        const otherActive = db.data.idAdmins.filter(
          (a) => a.id !== existing.id && a.status === 'active'
        ).length;
        if (otherActive < 1) {
          sendJson(res, 400, {
            error: 'At least one active ID Admin must remain to prevent lockout.',
          });
          return true;
        }
      }

      const idChanged = nextId !== previousId;
      const passwordChanged = Boolean(newPassword);
      const statusChanged = nextStatus !== existing.status;
      const now = new Date().toISOString();

      existing.id = nextId;
      existing.fullName = nextName || existing.fullName;
      existing.role = nextRole || existing.role;
      existing.status = nextStatus;
      existing.updatedAt = now;

      let passwordEvent = 'Unchanged';
      if (passwordChanged) {
        const creds = hashPassword(newPassword);
        existing.salt = creds.salt;
        existing.hash = creds.hash;
        existing.fingerprint = creds.fingerprint;
        existing.passwordUpdatedAt = now;
        passwordEvent = `Password changed (masked · fp:${creds.fingerprint})`;
      }

      if (isIdAdminTarget) {
        const isSelf = previousId.toUpperCase() === idAdmin.id.toUpperCase();
        if (isSelf) {
          db.updateIdAdminSessionIdentity(previousId, existing);
          if (passwordChanged) db.revokeIdAdminSessionsById(existing.id, currentToken);
        } else if (idChanged || passwordChanged || nextStatus === 'suspended') {
          db.revokeIdAdminSessionsById(previousId);
        }
      } else if (idChanged || passwordChanged || nextStatus === 'suspended') {
        db.revokeAdminSessionsById(previousId);
      }
      db.save();

      const prefix = isIdAdminTarget ? 'ID_ADMIN_' : '';
      let action = isIdAdminTarget ? 'UPDATE_ID_ADMIN' : 'UPDATE_ADMIN';
      if (idChanged && passwordChanged) action = `${prefix}CHANGE_ID_AND_PASSWORD`;
      else if (idChanged) action = `${prefix}CHANGE_ID`;
      else if (passwordChanged) action = `${prefix}CHANGE_PASSWORD`;
      else if (statusChanged) {
        action =
          nextStatus === 'active'
            ? isIdAdminTarget
              ? 'ACTIVATE_ID_ADMIN'
              : 'ACTIVATE_ADMIN'
            : isIdAdminTarget
              ? 'SUSPEND_ID_ADMIN'
              : 'SUSPEND_ADMIN';
      }

      const auditEntry = await appendIdAdminAudit({
        action,
        adminRecord: {
          ...existing,
          role: `${isIdAdminTarget ? '[ID Admin]' : '[Outage Admin]'} ${existing.role}`,
        },
        previousAdminId: idChanged ? previousId : '-',
        passwordEvent,
        performedBy: idAdmin,
      });

      sendJson(res, 200, {
        admin: db.publicAdminRecord(existing, accountType),
        currentIdAdmin: db.getSession('idAdmin', currentToken),
        ...listAllAccountsPayload(),
        auditEntry,
      });
      return true;
    }

    sendJson(res, 404, { error: 'API endpoint not found.' });
    return true;
  } catch (err) {
    sendJson(res, 500, { error: err?.message || 'Internal server error' });
    return true;
  }
}
