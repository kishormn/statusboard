import { outageStore, STAGES } from '../store/outageStore.js';
import { renderIncidentFolioCard } from '../views/statusPage.js';
import {
  closeTopLayerDialog,
  escapeHtml,
  formatClockTime,
  formatDuration,
  formatRelativeTime,
  setupDialogLightDismissFallback,
  setupFormValidationA11y,
  setupSheetSwipeToDismiss,
} from '../utils/webPlatform.js';

function sheetSuffix(auditEntry) {
  if (!auditEntry) return '';
  return auditEntry.sheetSynced ? ' · Logged to Google Sheet ✓' : ' · Saved locally';
}

function generateStrongPassword(len = 12) {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnopqrstuvwxyz';
  const digits = '23456789';
  const symbols = '@#$!%&*';
  const all = upper + lower + digits + symbols;
  const pick = (str) => str[Math.floor(Math.random() * str.length)];
  const chars = [pick(upper), pick(lower), pick(digits), pick(symbols)];
  while (chars.length < len) chars.push(pick(all));
  return chars.sort(() => Math.random() - 0.5).join('');
}

const APPS_SCRIPT_TEMPLATE = `const OUTAGE_SHEET_ID = '1ORONYAVDz4LA4b7RnEvYGlEEbavz8ZEgyUWV6HMojLg';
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
    if (row.length > 0) sheet.appendRow(row);

    return ContentService.createTextOutput(JSON.stringify({ ok: true }))
      .setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService.createTextOutput(JSON.stringify({ ok: false, error: String(err) }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}`;

export class ModalsController {
  constructor({ onToast, onStoreMutated }) {
    this.onToast = onToast;
    this.onStoreMutated = onStoreMutated;

    // Dialog 1: Customer Detail
    this.detailDialog = document.getElementById('incident-detail-dialog');
    this.detailContent = document.getElementById('detail-dialog-content');
    this.currentDetailId = null;

    // Dialog 2: Admin Add / Edit Outage Composer
    this.editorDialog = document.getElementById('incident-editor-dialog');
    this.editorForm = document.getElementById('incident-editor-form');
    this.editorTitleInput = document.getElementById('outage-title');
    this.editorMsgInput = document.getElementById('outage-status-msg');
    this.editorAuthorInput = document.getElementById('outage-author');
    this.editorIdInput = document.getElementById('editor-incident-id');
    this.editorServiceChips = document.getElementById('editor-service-chips');
    this.customServiceInput = document.getElementById('custom-service-input');
    this.editorPreviewMount = document.getElementById('editor-live-preview');
    this.editorCounter = document.getElementById('status-msg-counter');
    this.editorUnsavedGuard = document.getElementById('editor-unsaved-guard');
    this.editorTimelineWrap = document.getElementById('timeline-mode-wrap');
    this.editorAppendCheck = document.getElementById('append-timeline-check');
    this.editorSubmitBtn = document.getElementById('editor-submit-btn');
    this.editorSelectedServices = new Set();
    this.editorIsDirty = false;
    this.editorValidation = setupFormValidationA11y(this.editorForm);

    // Dialog 3: Close / Resolve Outage
    this.closeDialog = document.getElementById('close-outage-dialog');
    this.closeForm = document.getElementById('close-outage-form');
    this.closeIdInput = document.getElementById('close-incident-id');
    this.closeSummaryEl = document.getElementById('close-incident-summary');
    this.resolutionNoteInput = document.getElementById('resolution-note');
    this.closeConfirmBtn = document.getElementById('close-confirm-btn');
    this.closeValidation = setupFormValidationA11y(this.closeForm);

    // Dialog 4: Delete Outage Confirmation
    this.deleteDialog = document.getElementById('delete-outage-dialog');
    this.deleteSummaryEl = document.getElementById('delete-incident-summary');
    this.pendingDeleteId = null;

    // Dialog 5: ID Admin — Add / Edit Admin or ID Admin Credentials
    this.idAdminDialog = document.getElementById('idadmin-editor-dialog');
    this.idAdminForm = document.getElementById('idadmin-editor-form');
    this.idAdminOrigId = document.getElementById('idadmin-original-id');
    this.idAdminOrigType = document.getElementById('idadmin-original-type');
    this.idAdminTypeFieldset = document.getElementById('idadmin-account-type-fieldset');
    this.idAdminAssignedId = document.getElementById('idadmin-assigned-id');
    this.idAdminFullName = document.getElementById('idadmin-fullname');
    this.idAdminRole = document.getElementById('idadmin-role');
    this.idAdminPassword = document.getElementById('idadmin-password');
    this.idAdminPwToggle = document.getElementById('idadmin-pw-toggle');
    this.idAdminServerErr = document.getElementById('idadmin-form-server-error');
    this.idAdminSubmitBtn = document.getElementById('idadmin-submit-btn');
    this.idAdminValidation = setupFormValidationA11y(this.idAdminForm);

    // Dialog 6: ID Admin — Delete Account Confirmation
    this.idAdminDeleteDialog = document.getElementById('idadmin-delete-dialog');
    this.idAdminDeleteSummary = document.getElementById('idadmin-delete-summary');
    this.pendingDeleteAdminId = null;
    this.pendingDeleteAdminType = 'admin';

    // Dialog 7: Google Sheets Bridge (GitHub Pages Static Mode)
    this.sheetBridgeDialog = document.getElementById('sheet-bridge-dialog');
    this.sheetBridgeForm = document.getElementById('sheet-bridge-form');
    this.sheetWebhookInput = document.getElementById('sheet-webhook-url');
    this.sheetBridgeError = document.getElementById('sheet-bridge-error');
    this.sheetBridgeSaveBtn = document.getElementById('sheet-bridge-save-btn');

    this.#bindDialogs();
  }

  #bindDialogs() {
    // --- Dialog 1: Customer Detail ---
    this.detailDialog.addEventListener('cancel', (e) => {
      e.preventDefault();
      closeTopLayerDialog(this.detailDialog);
    });
    setupDialogLightDismissFallback(this.detailDialog, () => closeTopLayerDialog(this.detailDialog));
    setupSheetSwipeToDismiss(this.detailDialog, () => closeTopLayerDialog(this.detailDialog));

    this.detailContent.addEventListener('click', async (e) => {
      if (e.target.closest('[data-detail-close]')) {
        closeTopLayerDialog(this.detailDialog);
        return;
      }

      const subBtn = e.target.closest('[data-detail-subscribe]');
      if (subBtn && this.currentDetailId) {
        const subscribed = outageStore.toggleSubscription(this.currentDetailId);
        this.renderDetailContent(this.currentDetailId, subscribed);
        this.onToast(
          subscribed
            ? `Subscribed to live alerts for ${this.currentDetailId}`
            : `Unsubscribed from ${this.currentDetailId}`
        );
        return;
      }

      const copyBtn = e.target.closest('[data-detail-copy]');
      if (copyBtn && this.currentDetailId) {
        const shareUrl = `${window.location.origin}${window.location.pathname}#/status?incident=${encodeURIComponent(this.currentDetailId)}`;
        try {
          await navigator.clipboard.writeText(shareUrl);
        } catch {
          // ignore
        }
        copyBtn.innerHTML = `
          <svg viewBox="0 0 18 18" fill="none" aria-hidden="true">
            <path d="M4 9.5L7.5 13L14 5.5" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
          </svg>
          <span>Link copied</span>
        `;
        setTimeout(() => {
          if (this.detailDialog.open && this.currentDetailId) {
            this.renderDetailContent(this.currentDetailId);
          }
        }, 1600);
      }
    });

    // --- Dialog 2: Admin Outage Editor ---
    const requestCloseEditor = () => {
      if (this.editorIsDirty) {
        this.editorUnsavedGuard.classList.add('is-visible');
        document.getElementById('editor-discard-btn')?.focus();
        return;
      }
      closeTopLayerDialog(this.editorDialog);
    };

    this.editorDialog.addEventListener('cancel', (e) => {
      e.preventDefault();
      requestCloseEditor();
    });
    setupDialogLightDismissFallback(this.editorDialog, requestCloseEditor);
    setupSheetSwipeToDismiss(this.editorDialog, requestCloseEditor);

    document.getElementById('editor-close-btn').addEventListener('click', requestCloseEditor);
    document.getElementById('editor-cancel-btn').addEventListener('click', requestCloseEditor);

    document.getElementById('editor-discard-btn').addEventListener('click', () => {
      this.editorIsDirty = false;
      this.editorUnsavedGuard.classList.remove('is-visible');
      this.editorDialog.setAttribute('closedby', 'any');
      closeTopLayerDialog(this.editorDialog);
    });

    document.getElementById('editor-keep-btn').addEventListener('click', () => {
      this.editorUnsavedGuard.classList.remove('is-visible');
      this.editorTitleInput.focus();
    });

    this.editorForm.addEventListener('input', () => {
      this.#markEditorDirty();
      this.#updateEditorPreview();
    });

    this.editorForm.addEventListener('change', () => {
      this.#markEditorDirty();
      this.#updateEditorPreview();
    });

    this.editorServiceChips.addEventListener('click', (e) => {
      const btn = e.target.closest('.svc-toggle-chip');
      if (!btn) return;
      const svc = btn.dataset.service;
      if (this.editorSelectedServices.has(svc)) {
        this.editorSelectedServices.delete(svc);
        btn.setAttribute('aria-pressed', 'false');
      } else {
        this.editorSelectedServices.add(svc);
        btn.setAttribute('aria-pressed', 'true');
      }
      document.getElementById('services-error').hidden = this.editorSelectedServices.size > 0;
      this.#markEditorDirty();
      this.#updateEditorPreview();
    });

    const addCustomService = () => {
      const val = this.customServiceInput.value.trim();
      if (!val) return;
      this.editorSelectedServices.add(val);
      this.customServiceInput.value = '';
      this.#renderEditorServiceChips();
      document.getElementById('services-error').hidden = true;
      this.#markEditorDirty();
      this.#updateEditorPreview();
    };

    document.getElementById('add-custom-service-btn').addEventListener('click', addCustomService);
    this.customServiceInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.isComposing) {
        e.preventDefault();
        addCustomService();
      }
    });

    document.getElementById('status-template-chips').addEventListener('click', (e) => {
      const btn = e.target.closest('.template-chip');
      if (!btn) return;
      this.editorMsgInput.value = btn.dataset.template;
      this.editorMsgInput.dispatchEvent(new Event('input', { bubbles: true }));
      this.editorMsgInput.focus();
    });

    this.editorForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const validFields = this.editorValidation.validateAll();
      const hasServices = this.editorSelectedServices.size > 0;
      document.getElementById('services-error').hidden = hasServices;
      if (!validFields || !hasServices) return;

      const formData = new FormData(this.editorForm);
      const id = String(formData.get('id') || '').trim();
      const payload = {
        title: String(formData.get('title') || ''),
        severity: String(formData.get('severity') || 'major'),
        stage: String(formData.get('stage') || 'investigating'),
        services: [...this.editorSelectedServices],
        statusMessage: String(formData.get('statusMessage') || ''),
        author: String(formData.get('author') || ''),
        appendUpdate: this.editorAppendCheck.checked,
      };

      const labelEl = this.editorSubmitBtn.querySelector('.btn-label');
      const prevText = labelEl.textContent;
      this.editorSubmitBtn.disabled = true;
      labelEl.textContent = 'Logging to Sheet...';

      try {
        const res = id
          ? await outageStore.editOutage(id, payload)
          : await outageStore.addOutage(payload);

        this.editorIsDirty = false;
        this.editorUnsavedGuard.classList.remove('is-visible');
        this.editorDialog.setAttribute('closedby', 'any');
        closeTopLayerDialog(this.editorDialog);
        this.onToast(
          `${id ? `Updated ${res.outage.id}` : `Published ${res.outage.id}`}${sheetSuffix(res.auditEntry)}`
        );
        this.onStoreMutated();
      } catch (err) {
        this.onToast(err.message || 'Could not save outage');
      } finally {
        this.editorSubmitBtn.disabled = false;
        labelEl.textContent = prevText;
      }
    });

    // --- Dialog 3: Close / Resolve Outage ---
    this.closeDialog.addEventListener('cancel', (e) => {
      e.preventDefault();
      closeTopLayerDialog(this.closeDialog);
    });
    setupDialogLightDismissFallback(this.closeDialog, () => closeTopLayerDialog(this.closeDialog));
    setupSheetSwipeToDismiss(this.closeDialog, () => closeTopLayerDialog(this.closeDialog));

    document.getElementById('close-modal-x-btn').addEventListener('click', () => {
      closeTopLayerDialog(this.closeDialog);
    });
    document.getElementById('close-cancel-btn').addEventListener('click', () => {
      closeTopLayerDialog(this.closeDialog);
    });

    this.closeForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!this.closeValidation.validateAll()) return;
      const id = this.closeIdInput.value;
      const note = this.resolutionNoteInput.value;
      const prevLabel = this.closeConfirmBtn.textContent;
      this.closeConfirmBtn.disabled = true;
      this.closeConfirmBtn.textContent = 'Closing & Logging...';

      try {
        const res = await outageStore.closeOutage(id, note);
        closeTopLayerDialog(this.closeDialog);
        this.onToast(`Closed ${res.outage.id}${sheetSuffix(res.auditEntry)}`);
        this.onStoreMutated();
      } catch (err) {
        this.onToast(err.message || 'Could not close outage');
      } finally {
        this.closeConfirmBtn.disabled = false;
        this.closeConfirmBtn.textContent = prevLabel;
      }
    });

    // --- Dialog 4: Delete Outage Confirmation ---
    this.deleteDialog.addEventListener('cancel', (e) => {
      e.preventDefault();
      closeTopLayerDialog(this.deleteDialog, 'cancel');
    });
    setupDialogLightDismissFallback(this.deleteDialog, () =>
      closeTopLayerDialog(this.deleteDialog, 'cancel')
    );

    this.deleteDialog.addEventListener('close', async () => {
      const choice = this.deleteDialog.returnValue;
      this.deleteDialog.returnValue = '';
      if (choice === 'delete' && this.pendingDeleteId) {
        const id = this.pendingDeleteId;
        this.pendingDeleteId = null;
        try {
          const res = await outageStore.deleteOutage(id);
          this.onToast(`Deleted ${id}${sheetSuffix(res.auditEntry)}`);
          this.onStoreMutated();
        } catch (err) {
          this.onToast(err.message || 'Could not delete outage');
        }
      }
      this.pendingDeleteId = null;
    });

    // --- Dialog 5: ID Admin — Add / Edit Admin or ID Admin Credentials ---
    const closeIdEditor = () => closeTopLayerDialog(this.idAdminDialog);
    this.idAdminDialog.addEventListener('cancel', (e) => {
      e.preventDefault();
      closeIdEditor();
    });
    setupDialogLightDismissFallback(this.idAdminDialog, closeIdEditor);
    setupSheetSwipeToDismiss(this.idAdminDialog, closeIdEditor);

    document.getElementById('idadmin-editor-close-btn').addEventListener('click', closeIdEditor);
    document.getElementById('idadmin-cancel-btn').addEventListener('click', closeIdEditor);

    this.idAdminPwToggle.addEventListener('click', () => {
      const show = this.idAdminPassword.type === 'password';
      this.idAdminPassword.type = show ? 'text' : 'password';
      this.idAdminPwToggle.textContent = show ? 'Hide' : 'Show';
      this.idAdminPwToggle.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
    });

    const getSelectedAccountType = () =>
      this.idAdminOrigType.value ||
      this.idAdminForm.querySelector('input[name="accountType"]:checked')?.value ||
      'admin';

    const generateNextIdForType = (accountType) => {
      if (accountType === 'id-admin') {
        const nums = (outageStore.idAdmins || [])
          .map((a) => Number(String(a.id).replace(/\D/g, '')))
          .filter((n) => !Number.isNaN(n));
        const next = (nums.length ? Math.max(...nums) : 0) + 1;
        return `IDADMIN-${String(next).padStart(2, '0')}`;
      }
      const nums = (outageStore.admins || [])
        .map((a) => Number(String(a.id).replace(/\D/g, '')))
        .filter((n) => !Number.isNaN(n));
      const next = (nums.length ? Math.max(...nums) : 100) + 1;
      return `ADM-${next}`;
    };

    const syncAccountTypeLabels = (accountType, autoReplaceId = false) => {
      const isIdAdmin = accountType === 'id-admin';
      const idLabel = document.getElementById('idadmin-id-label');
      const heading = document.getElementById('idadmin-editor-title');
      const eyebrow = document.getElementById('idadmin-editor-eyebrow');

      if (!this.idAdminOrigId.value) {
        eyebrow.textContent = isIdAdmin ? 'ASSIGN NEW ID ADMIN' : 'ASSIGN NEW OUTAGE ADMIN';
        heading.textContent = isIdAdmin ? 'Add ID Admin' : 'Add Outage Admin';
      }
      if (idLabel) idLabel.textContent = isIdAdmin ? 'Assigned ID Admin ID' : 'Assigned Admin ID';
      this.idAdminAssignedId.placeholder = isIdAdmin ? 'e.g., IDADMIN-02' : 'e.g., ADM-105';
      this.idAdminRole.placeholder = isIdAdmin
        ? 'e.g., Security & Identity Admin'
        : 'e.g., Site Reliability';

      if (autoReplaceId && !this.idAdminOrigId.value) {
        this.idAdminAssignedId.value = generateNextIdForType(accountType);
      }
    };

    this.idAdminTypeFieldset.addEventListener('change', (e) => {
      if (e.target?.name === 'accountType') {
        syncAccountTypeLabels(e.target.value, true);
      }
    });

    document.getElementById('idadmin-gen-id-btn').addEventListener('click', () => {
      this.idAdminAssignedId.value = generateNextIdForType(getSelectedAccountType());
      this.idAdminAssignedId.dispatchEvent(new Event('input', { bubbles: true }));
    });

    document.getElementById('idadmin-gen-pw-btn').addEventListener('click', () => {
      const pw = generateStrongPassword(12);
      this.idAdminPassword.value = pw;
      this.idAdminPassword.type = 'text';
      this.idAdminPwToggle.textContent = 'Hide';
      this.idAdminPassword.dispatchEvent(new Event('input', { bubbles: true }));
    });

    this.idAdminForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      this.idAdminServerErr.hidden = true;
      if (!this.idAdminValidation.validateAll()) return;

      const originalId = this.idAdminOrigId.value.trim();
      const accountType = getSelectedAccountType();
      const adminId = this.idAdminAssignedId.value.trim().toUpperCase();
      const fullName = this.idAdminFullName.value.trim();
      const role =
        this.idAdminRole.value.trim() ||
        (accountType === 'id-admin' ? 'ID Administrator' : 'Outage Admin');
      const password = this.idAdminPassword.value;
      const status =
        this.idAdminForm.querySelector('input[name="status"]:checked')?.value || 'active';

      const labelEl = this.idAdminSubmitBtn.querySelector('.btn-label');
      const prevLabel = labelEl.textContent;
      this.idAdminSubmitBtn.disabled = true;
      labelEl.textContent = 'Saving & Logging...';

      try {
        let res;
        if (originalId) {
          res = await outageStore.updateAdminAccount(originalId, {
            accountType,
            newAdminId: adminId,
            fullName,
            role,
            status,
            password: password || undefined,
          });
        } else {
          res = await outageStore.createAdminAccount({
            accountType,
            adminId,
            fullName,
            role,
            password,
            status,
          });
        }

        closeTopLayerDialog(this.idAdminDialog);
        const roleTag = accountType === 'id-admin' ? 'ID Admin' : 'Admin';
        this.onToast(
          `${originalId ? `Updated ${roleTag} ${res.admin.id}` : `Assigned ${roleTag} ${res.admin.id}`}${sheetSuffix(res.auditEntry)}`
        );
        this.onStoreMutated();
      } catch (err) {
        this.idAdminServerErr.textContent = err.message || 'Could not save credentials.';
        this.idAdminServerErr.hidden = false;
      } finally {
        this.idAdminSubmitBtn.disabled = false;
        labelEl.textContent = prevLabel;
      }
    });

    // --- Dialog 6: ID Admin — Delete Confirmation ---
    this.idAdminDeleteDialog.addEventListener('cancel', (e) => {
      e.preventDefault();
      closeTopLayerDialog(this.idAdminDeleteDialog, 'cancel');
    });
    setupDialogLightDismissFallback(this.idAdminDeleteDialog, () =>
      closeTopLayerDialog(this.idAdminDeleteDialog, 'cancel')
    );

    this.idAdminDeleteDialog.addEventListener('close', async () => {
      const choice = this.idAdminDeleteDialog.returnValue;
      this.idAdminDeleteDialog.returnValue = '';
      if (choice === 'delete' && this.pendingDeleteAdminId) {
        const id = this.pendingDeleteAdminId;
        const type = this.pendingDeleteAdminType || 'admin';
        this.pendingDeleteAdminId = null;
        try {
          const res = await outageStore.deleteAdminAccount(id, type);
          this.onToast(`Removed ${id}${sheetSuffix(res.auditEntry)}`);
          this.onStoreMutated();
        } catch (err) {
          this.onToast(err.message || 'Could not remove account');
        }
      }
      this.pendingDeleteAdminId = null;
    });

    this._syncAccountTypeLabels = syncAccountTypeLabels;
    this._generateNextIdForType = generateNextIdForType;

    // --- Dialog 7: Google Sheets Bridge (GitHub Pages Static Mode) ---
    if (this.sheetBridgeDialog) {
      const closeBridge = () => closeTopLayerDialog(this.sheetBridgeDialog);
      this.sheetBridgeDialog.addEventListener('cancel', (e) => {
        e.preventDefault();
        closeBridge();
      });
      setupDialogLightDismissFallback(this.sheetBridgeDialog, closeBridge);
      setupSheetSwipeToDismiss(this.sheetBridgeDialog, closeBridge);

      document.getElementById('sheet-bridge-close-btn')?.addEventListener('click', closeBridge);

      document.getElementById('copy-apps-script-btn')?.addEventListener('click', async (e) => {
        const btn = e.currentTarget;
        try {
          await navigator.clipboard.writeText(APPS_SCRIPT_TEMPLATE);
          btn.textContent = 'Copied Apps Script ✓';
          this.onToast('Copied Code.gs to clipboard — paste into script.google.com');
          setTimeout(() => {
            btn.textContent = 'Copy Apps Script Code';
          }, 2200);
        } catch {
          this.onToast('Copy failed — you can copy google-apps-script/Code.gs from the repo');
        }
      });

      document.getElementById('sheet-bridge-clear-btn')?.addEventListener('click', () => {
        outageStore.setWebhookUrl('');
        this.sheetWebhookInput.value = '';
        this.sheetBridgeError.hidden = true;
        closeBridge();
        this.onToast('Disconnected Google Sheets webhook');
        this.onStoreMutated();
      });

      this.sheetBridgeForm?.addEventListener('submit', async (e) => {
        e.preventDefault();
        this.sheetBridgeError.hidden = true;
        const url = this.sheetWebhookInput.value.trim();
        const prevText = this.sheetBridgeSaveBtn.textContent;
        this.sheetBridgeSaveBtn.disabled = true;
        this.sheetBridgeSaveBtn.textContent = 'Sending test row...';
        try {
          await outageStore.testAndSaveWebhookUrl(url);
          closeBridge();
          this.onToast('Google Sheets connected ✓ Sent test row to Outage Audit Log');
          this.onStoreMutated();
        } catch (err) {
          this.sheetBridgeError.textContent = err.message || 'Could not connect webhook URL.';
          this.sheetBridgeError.hidden = false;
        } finally {
          this.sheetBridgeSaveBtn.disabled = false;
          this.sheetBridgeSaveBtn.textContent = prevText;
        }
      });
    }
  }

  /* ========================================================================
     Public Open Methods
     ======================================================================== */

  openIncidentDetail(id) {
    const incident = outageStore.getById(id);
    if (!incident) return;
    this.currentDetailId = id;
    this.renderDetailContent(id);
    if (!this.detailDialog.open) {
      this.detailDialog.showModal();
    }
  }

  refreshOpenDetailIfNeeded() {
    if (this.detailDialog.open && this.currentDetailId) {
      if (outageStore.getById(this.currentDetailId)) {
        this.renderDetailContent(this.currentDetailId);
      } else {
        closeTopLayerDialog(this.detailDialog);
      }
    }
  }

  renderDetailContent(id, justSubscribed = false) {
    const incident = outageStore.getById(id);
    if (!incident) return;

    const isResolved = incident.status === 'resolved';
    const sevAttr = isResolved ? 'resolved' : incident.severity;
    const sevLabel = isResolved ? 'Resolved' : incident.severity;
    const subscribed = outageStore.isSubscribed(id);
    const stageIdx = Math.max(0, STAGES.indexOf(incident.stage));

    const stageRailHtml = STAGES.map((st, idx) => {
      const classes = ['detail-stage-node'];
      if (isResolved) classes.push('is-resolved');
      else if (idx < stageIdx) classes.push('is-reached');
      else if (idx === stageIdx) classes.push('is-current');
      return `
        <div class="${classes.join(' ')}">
          <div class="detail-stage-bar"></div>
          <span class="detail-stage-name">${escapeHtml(st)}</span>
        </div>
      `;
    }).join('');

    const servicesHtml = incident.services
      .map((s) => `<span class="service-tag">${escapeHtml(s)}</span>`)
      .join('');

    const timelineHtml = incident.updates
      .map(
        (upd, i) => `
        <li class="timeline-item" data-stage="${escapeHtml(upd.stage)}" style="--item-index: ${i};">
          <span class="timeline-dot" aria-hidden="true"></span>
          <div class="timeline-meta">
            <span class="timeline-stage">${escapeHtml(upd.stage)}</span>
            <span class="timeline-time">${escapeHtml(formatClockTime(upd.timestamp))} (${escapeHtml(formatRelativeTime(upd.timestamp))})</span>
          </div>
          <p class="timeline-msg">${escapeHtml(upd.message)}</p>
          <span class="spotlight-author">Posted by ${escapeHtml(upd.author)}${upd.adminId ? ` (${escapeHtml(upd.adminId)})` : ''}</span>
        </li>
      `
      )
      .join('');

    this.detailContent.innerHTML = `
      <header class="dialog-header">
        <div class="dialog-header-copy">
          <div class="folio-badges" style="margin-bottom: 4px;">
            <span class="mono-code">${escapeHtml(incident.id)}</span>
            <span class="severity-tag" data-severity="${escapeHtml(sevAttr)}">${escapeHtml(sevLabel)}</span>
            <span class="folio-duration">
              ${
                isResolved
                  ? `Resolved in ${escapeHtml(formatDuration(incident.createdAt, incident.resolvedAt))}`
                  : `Active ${escapeHtml(formatDuration(incident.createdAt))}`
              }
            </span>
          </div>
          <h1 class="dialog-title" id="detail-dialog-title">${escapeHtml(incident.title)}</h1>
        </div>
        <button type="button" class="close-icon-btn" data-detail-close aria-label="Close outage details" autofocus>
          <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
            <path d="M5 5L15 15M15 5L5 15" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
          </svg>
        </button>
      </header>

      <div class="detail-stage-track" aria-label="Incident progress stage: ${escapeHtml(incident.stage)}">
        ${stageRailHtml}
      </div>

      <section class="detail-status-spotlight" aria-label="Latest status entered by admin">
        <div class="spotlight-label">
          <span>Latest Status Update</span>
          <span>${escapeHtml(formatRelativeTime(incident.updatedAt))}</span>
        </div>
        <p class="spotlight-message">${escapeHtml(incident.statusMessage)}</p>
        <span class="spotlight-author">Published by ${escapeHtml(incident.author)} · ${escapeHtml(formatClockTime(incident.updatedAt))}</span>
      </section>

      <div>
        <div class="timeline-heading">Affected Systems</div>
        <div class="service-tag-list">${servicesHtml}</div>
      </div>

      <div class="detail-action-bar">
        <button
          type="button"
          class="btn ${subscribed ? 'btn-subscribed' : 'btn-primary'} btn-sm"
          data-detail-subscribe
          aria-pressed="${subscribed}"
        >
          <svg class="${justSubscribed ? 'bell-ringing' : ''}" viewBox="0 0 18 18" fill="none" aria-hidden="true">
            <path d="M9 2.5A4.2 4.2 0 0 0 4.8 6.7v2.6L3.4 11.4a.8.8 0 0 0 .68 1.23h9.84a.8.8 0 0 0 .68-1.23l-1.4-2.1V6.7A4.2 4.2 0 0 0 9 2.5Z" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/>
            <path d="M7.3 14.5a1.8 1.8 0 0 0 3.4 0" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
          </svg>
          <span>${subscribed ? 'Subscribed to updates' : 'Notify me of updates'}</span>
        </button>

        <button type="button" class="btn btn-subtle btn-sm" data-detail-copy>
          <svg viewBox="0 0 18 18" fill="none" aria-hidden="true">
            <rect x="6" y="6" width="8.5" height="8.5" rx="2" stroke="currentColor" stroke-width="1.5"/>
            <path d="M12 6V4.5A1.5 1.5 0 0 0 10.5 3H4.5A1.5 1.5 0 0 0 3 4.5v6A1.5 1.5 0 0 0 4.5 12H6" stroke="currentColor" stroke-width="1.5"/>
          </svg>
          <span>Copy status link</span>
        </button>
      </div>

      <section aria-label="Full incident update history">
        <div class="timeline-heading">Update Timeline (${incident.updates.length})</div>
        <ol class="timeline-list">${timelineHtml}</ol>
      </section>
    `;
  }

  openEditor(incidentId = null) {
    const existing = incidentId ? outageStore.getById(incidentId) : null;
    const signedAdmin = outageStore.adminUser;
    const defaultAuthor = signedAdmin
      ? `${signedAdmin.fullName}${signedAdmin.role ? ` · ${signedAdmin.role}` : ''}`
      : 'Incident Commander';

    this.editorForm.reset();
    this.editorValidation.resetValidation();
    this.editorIsDirty = false;
    this.editorUnsavedGuard.classList.remove('is-visible');
    this.editorDialog.setAttribute('closedby', 'any');
    document.getElementById('services-error').hidden = true;

    const eyebrow = document.getElementById('editor-eyebrow');
    const heading = document.getElementById('editor-dialog-title');
    const submitLabel = document.querySelector('#editor-submit-btn .btn-label');

    if (existing) {
      this.editorIdInput.value = existing.id;
      eyebrow.textContent = `EDITING ${existing.id}`;
      heading.textContent = 'Update Prevailing Outage';
      submitLabel.textContent = 'Publish & Log Update';
      this.editorTitleInput.value = existing.title;
      this.editorMsgInput.value = existing.statusMessage;
      this.editorAuthorInput.value = defaultAuthor;
      this.editorTimelineWrap.hidden = false;
      this.editorAppendCheck.checked = true;

      const sevRadio = this.editorForm.querySelector(
        `input[name="severity"][value="${existing.severity}"]`
      );
      if (sevRadio) sevRadio.checked = true;

      const stageVal = existing.stage === 'resolved' ? 'monitoring' : existing.stage;
      const stageRadio = this.editorForm.querySelector(`input[name="stage"][value="${stageVal}"]`);
      if (stageRadio) stageRadio.checked = true;

      this.editorSelectedServices = new Set(existing.services);
    } else {
      this.editorIdInput.value = '';
      eyebrow.textContent = 'NEW OUTAGE';
      heading.textContent = 'Declare Active Outage';
      submitLabel.textContent = 'Publish & Log Outage';
      this.editorAuthorInput.value = defaultAuthor;
      this.editorTimelineWrap.hidden = true;
      this.editorSelectedServices = new Set(['API Gateway']);
    }

    this.#renderEditorServiceChips();
    this.#updateEditorPreview();
    this.editorDialog.showModal();
  }

  #markEditorDirty() {
    if (!this.editorIsDirty) {
      this.editorIsDirty = true;
      this.editorDialog.setAttribute('closedby', 'none');
    }
  }

  #renderEditorServiceChips() {
    const allServices = new Set([...outageStore.getAllServiceNames(), ...this.editorSelectedServices]);
    this.editorServiceChips.innerHTML = [...allServices]
      .map((svc) => {
        const active = this.editorSelectedServices.has(svc);
        return `
          <button
            type="button"
            class="svc-toggle-chip"
            data-service="${escapeHtml(svc)}"
            aria-pressed="${active}"
          >
            <span>${active ? '✓' : '+'}</span>
            <span>${escapeHtml(svc)}</span>
          </button>
        `;
      })
      .join('');
  }

  #updateEditorPreview() {
    const msg = this.editorMsgInput.value;
    this.editorCounter.textContent = `${msg.length} / 600`;

    const severity =
      this.editorForm.querySelector('input[name="severity"]:checked')?.value || 'major';
    const stage =
      this.editorForm.querySelector('input[name="stage"]:checked')?.value || 'investigating';
    const services =
      this.editorSelectedServices.size > 0 ? [...this.editorSelectedServices] : ['Select system'];

    const previewIncident = {
      id: this.editorIdInput.value || 'INC-PREVIEW',
      title: this.editorTitleInput.value.trim() || 'Your outage headline appears here',
      severity,
      stage,
      status: 'active',
      services,
      statusMessage:
        msg.trim() ||
        'Your customer-facing status explanation will preview live here as you type.',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      resolvedAt: null,
    };

    this.editorPreviewMount.innerHTML = renderIncidentFolioCard(previewIncident, 0);
  }

  openCloseOutage(incidentId) {
    const incident = outageStore.getById(incidentId);
    if (!incident) return;

    this.closeValidation.resetValidation();
    this.closeIdInput.value = incident.id;
    document.getElementById('close-dialog-eyebrow').textContent = `RESOLVE ${incident.id}`;
    this.closeSummaryEl.textContent = `Closing "${incident.title}" will remove it from active outages on the Status Page and append a resolution entry to Google Sheets.`;
    this.resolutionNoteInput.value =
      'Service has been fully restored and all metrics have returned to normal across all regions. Thank you for your patience.';
    this.closeDialog.showModal();
  }

  openDeleteOutage(incidentId) {
    const incident = outageStore.getById(incidentId);
    if (!incident) return;

    this.pendingDeleteId = incident.id;
    this.deleteSummaryEl.textContent = `Remove ${incident.id} ("${incident.title}") permanently from the status history and log the deletion to Google Sheets?`;
    this.deleteDialog.showModal();
  }

  // ---- ID Admin Modals ----
  openIdAdminEditor(adminId = null, preferredType = 'admin') {
    const existing = adminId ? outageStore.findManagedAccount(adminId, preferredType) : null;
    const effectiveType = existing ? existing.accountType : preferredType === 'id-admin' ? 'id-admin' : 'admin';

    this.idAdminForm.reset();
    this.idAdminValidation.resetValidation();
    this.idAdminServerErr.hidden = true;
    this.idAdminPassword.type = 'password';
    this.idAdminPwToggle.textContent = 'Show';

    const eyebrow = document.getElementById('idadmin-editor-eyebrow');
    const title = document.getElementById('idadmin-editor-title');
    const pwLabel = document.getElementById('idadmin-password-label');
    const pwHint = document.getElementById('idadmin-pw-hint');
    const submitLabel = this.idAdminSubmitBtn.querySelector('.btn-label');

    const typeRadio = this.idAdminForm.querySelector(
      `input[name="accountType"][value="${effectiveType}"]`
    );
    if (typeRadio) typeRadio.checked = true;

    if (existing) {
      this.idAdminOrigId.value = existing.id;
      this.idAdminOrigType.value = existing.accountType;
      this.idAdminTypeFieldset.hidden = true;
      this.idAdminAssignedId.value = existing.id;
      this.idAdminFullName.value = existing.fullName;
      this.idAdminRole.value = existing.role || '';
      this.idAdminPassword.required = false;
      this.idAdminPassword.placeholder = 'Leave blank to keep existing password';
      eyebrow.textContent = `EDITING ${existing.accountType === 'id-admin' ? 'ID ADMIN' : 'OUTAGE ADMIN'} · ${existing.id}`;
      title.textContent =
        existing.accountType === 'id-admin'
          ? 'Change ID Admin ID / Password'
          : 'Change Admin ID / Password';
      pwLabel.textContent = 'New password (optional)';
      pwHint.textContent =
        'Enter a new password to rotate credentials, or leave blank to keep current password.';
      submitLabel.textContent = 'Save Changes & Log to Sheet';

      const statusRadio = this.idAdminForm.querySelector(
        `input[name="status"][value="${existing.status}"]`
      );
      if (statusRadio) statusRadio.checked = true;
    } else {
      this.idAdminOrigId.value = '';
      this.idAdminOrigType.value = '';
      this.idAdminTypeFieldset.hidden = false;
      this.idAdminAssignedId.value = this._generateNextIdForType(effectiveType);
      this.idAdminPassword.required = true;
      this.idAdminPassword.placeholder = 'Enter or generate password';
      pwLabel.textContent = 'Assign password';
      pwHint.textContent =
        'Minimum 6 characters. Assignment is logged automatically to the ID Admin Google Sheet.';
      submitLabel.textContent = 'Assign & Log to Sheet';
    }

    this._syncAccountTypeLabels(effectiveType, false);
    this.idAdminDialog.showModal();
  }

  openDeleteAdmin(adminId, accountType = 'admin') {
    const existing = outageStore.findManagedAccount(adminId, accountType);
    if (!existing) return;

    this.pendingDeleteAdminId = existing.id;
    this.pendingDeleteAdminType = existing.accountType;
    const label = existing.accountType === 'id-admin' ? 'ID Admin' : 'Outage Admin';
    this.idAdminDeleteSummary.textContent = `Revoke ${label} credentials for ${existing.id} (${existing.fullName})? They will immediately lose access, and this revocation will be logged in the ID Admin Google Sheet.`;
    this.idAdminDeleteDialog.showModal();
  }

  openSheetBridge() {
    if (!this.sheetBridgeDialog) return;
    this.sheetBridgeError.hidden = true;
    this.sheetWebhookInput.value = outageStore.getWebhookUrl();
    this.sheetBridgeDialog.showModal();
  }
}
