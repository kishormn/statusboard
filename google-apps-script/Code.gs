/**
 * StatusBoard — Google Apps Script Web App Bridge
 *
 * Enables live Google Sheets logging directly from GitHub Pages (no Node server needed):
 * 1. Go to https://script.google.com -> New Project.
 * 2. Replace everything in Code.gs with this script and click Save.
 * 3. Click Deploy -> New deployment -> Web app:
 *    - Execute as: Me
 *    - Who has access: Anyone
 * 4. Copy the Web App URL (ends in /exec) and paste it into the
 *    "Connect Google Sheet" modal inside StatusBoard Admin / ID Admin Console.
 */

const OUTAGE_SHEET_ID = '1ORONYAVDz4LA4b7RnEvYGlEEbavz8ZEgyUWV6HMojLg';
const OUTAGE_TAB = 'Outage_Updates_Log';

const ID_ADMIN_SHEET_ID = '15MsbieqeqHly5pBai3WuTo5Bpmal7vo2JnHKnCynNjQ';
const ID_ADMIN_TAB = 'ID_Admin_Audit_Log';

function doGet() {
  return ContentService.createTextOutput(
    JSON.stringify({ ok: true, service: 'StatusBoard Google Sheets Bridge' })
  ).setMimeType(ContentService.MimeType.JSON);
}

function doPost(e) {
  try {
    const raw = (e && e.postData && e.postData.contents) || '{}';
    const payload = JSON.parse(raw);
    const isIdAdmin = payload.sheetType === 'id-admin';
    const sheetId = isIdAdmin ? ID_ADMIN_SHEET_ID : OUTAGE_SHEET_ID;
    const tabName = payload.tabName || (isIdAdmin ? ID_ADMIN_TAB : OUTAGE_TAB);
    const row = Array.isArray(payload.row) ? payload.row : [];

    const ss = SpreadsheetApp.openById(sheetId);
    const sheet = ss.getSheetByName(tabName) || ss.getSheets()[0];
    if (row.length > 0) {
      sheet.appendRow(row);
    }

    return ContentService.createTextOutput(JSON.stringify({ ok: true })).setMimeType(
      ContentService.MimeType.JSON
    );
  } catch (err) {
    return ContentService.createTextOutput(
      JSON.stringify({ ok: false, error: String(err) })
    ).setMimeType(ContentService.MimeType.JSON);
  }
}
