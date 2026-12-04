/**
 * Server configuration for StatusBoard Google Sheets audit logging.
 */

export const SHEET_CONFIG = {
  outageAuditSheetId:
    process.env.OUTAGE_AUDIT_SHEET_ID || '1ORONYAVDz4LA4b7RnEvYGlEEbavz8ZEgyUWV6HMojLg',
  outageAuditTab: process.env.OUTAGE_AUDIT_TAB || 'Outage_Updates_Log',

  idAdminSheetId:
    process.env.ID_ADMIN_SHEET_ID || '15MsbieqeqHly5pBai3WuTo5Bpmal7vo2JnHKnCynNjQ',
  idAdminTab: process.env.ID_ADMIN_TAB || 'ID_Admin_Audit_Log',

  // Optional Apps Script webhooks when running outside an environment with gsheets CLI
  outageWebhookUrl: process.env.OUTAGE_SHEET_WEBHOOK_URL || '',
  idAdminWebhookUrl: process.env.ID_ADMIN_SHEET_WEBHOOK_URL || '',
};

export function getSheetUrls() {
  return {
    outageAuditUrl: `https://docs.google.com/spreadsheets/d/${SHEET_CONFIG.outageAuditSheetId}/edit`,
    idAdminUrl: `https://docs.google.com/spreadsheets/d/${SHEET_CONFIG.idAdminSheetId}/edit`,
  };
}
