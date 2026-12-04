import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { writeFile, unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { SHEET_CONFIG } from './config.js';

const execFileAsync = promisify(execFile);

// Serialize appends per spreadsheet so concurrent UI actions stay strictly ordered
const queues = new Map();

function enqueue(key, fn) {
  const prev = queues.get(key) || Promise.resolve();
  const next = prev.catch(() => {}).then(fn);
  queues.set(key, next);
  return next;
}

function sanitizeCell(val) {
  if (val === null || val === undefined) return '';
  return String(val).replace(/\r?\n/g, ' ').trim();
}

/**
 * Appends a single row safely using `gsheets mutate batch` with JSON `data`
 * (immune to comma/pipe/quote escaping issues), or optional webhook fallback.
 */
async function appendRowToSheet({ spreadsheetId, tabName, row, webhookUrl }) {
  const cleanRow = row.map(sanitizeCell);

  if (webhookUrl) {
    const res = await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tabName, row: cleanRow }),
    });
    if (!res.ok) {
      throw new Error(`Webhook HTTP ${res.status}`);
    }
    return { synced: true, transport: 'webhook' };
  }

  const tempPath = join(tmpdir(), `statusboard-sheet-${randomUUID()}.json`);
  const payload = [
    {
      op: 'append',
      range: `${tabName}!A1`,
      data: [cleanRow],
    },
  ];

  try {
    await writeFile(tempPath, JSON.stringify(payload), 'utf8');
    await execFileAsync('gsheets', ['mutate', 'batch', spreadsheetId, '-f', tempPath], {
      timeout: 15_000,
    });
    return { synced: true, transport: 'gsheets-cli' };
  } catch (err) {
    const message = err?.stderr?.trim() || err?.message || 'Google Sheets append failed';
    return { synced: false, error: message };
  } finally {
    await unlink(tempPath).catch(() => {});
  }
}

export async function logOutageEventToSheet(entry) {
  return enqueue('outage', () =>
    appendRowToSheet({
      spreadsheetId: SHEET_CONFIG.outageAuditSheetId,
      tabName: SHEET_CONFIG.outageAuditTab,
      webhookUrl: SHEET_CONFIG.outageWebhookUrl,
      row: [
        entry.timestamp,
        entry.logId,
        entry.action,
        entry.outageId,
        entry.title,
        entry.severity,
        entry.stage,
        entry.status,
        Array.isArray(entry.services) ? entry.services.join('; ') : entry.services,
        entry.statusMessage,
        entry.adminId,
        entry.adminName,
      ],
    })
  );
}

export async function logIdAdminEventToSheet(entry) {
  return enqueue('id-admin', () =>
    appendRowToSheet({
      spreadsheetId: SHEET_CONFIG.idAdminSheetId,
      tabName: SHEET_CONFIG.idAdminTab,
      webhookUrl: SHEET_CONFIG.idAdminWebhookUrl,
      row: [
        entry.timestamp,
        entry.logId,
        entry.action,
        entry.adminId,
        entry.previousAdminId || '-',
        entry.fullName,
        entry.role,
        entry.accountStatus,
        entry.passwordEvent,
        entry.performedBy,
      ],
    })
  );
}
