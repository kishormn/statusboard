/**
 * StatusBoard — Google Apps Script Web App Bridge
 *
 * Optional 1-minute setup to enable live Google Sheets logging directly from
 * static GitHub Pages hosting (no Node server required):
 *
 * 1. Go to https://script.google.com -> New Project.
 * 2. Paste this entire file into Code.gs.
 * 3. Click Deploy -> New deployment -> Web app:
 *    - Execute as: Me
 *    - Who has access: Anyone
 * 4. Copy the Web App URL and save it in localStorage under
 *    `statusboard.sheets.webhook.v1` (or set OUTAGE_SHEET_WEBHOOK_URL /
 *    ID_ADMIN_SHEET_WEBHOOK_URL when running the Node backend).
 */

const OUTAGE_SHEET_ID = '1ORONYAVDz4LA4b7RnEvYGlEEbavz8ZEgyUWV6HMojLg';
const OUTAGE_TAB = 'Outage_Updates_Log';

const ID_ADMIN_SHEET_ID = '15MsbieqeqHly5pBai3WuTo5Bpmal7vo2JnHKnCynNjQ';
const ID_ADMIN_TAB = 'ID_Admin_Audit_Log';

function doPost(e) {
  try {
    const payload = JSON.parse(e.postData.contents || '{}');
    const isIdAdmin = payload.sheetType === 'id-admin';
    const sheetId = isIdAdmin ? ID_ADMIN_SHEET_ID : OUTAGE_SHEET_ID;
    const tabName = payload.tabName || (isIdAdmin ? ID_ADMIN_TAB : OUTAGE_TAB);
    const row = Array.isArray(payload.row) ? payload.row : [];

    const ss = SpreadsheetApp.openById(sheetId);
    const sheet = ss.getSheetByName(tabName) || ss.getSheets()[0];
    sheet.appendRow(row);

    return ContentService.createTextOutput(JSON.stringify({ ok: true })).setMimeType(
      ContentService.MimeType.JSON
    );
  } catch (err) {
    return ContentService.createTextOutput(
      JSON.stringify({ ok: false, error: String(err) })
    ).setMimeType(ContentService.MimeType.JSON);
  }
}
