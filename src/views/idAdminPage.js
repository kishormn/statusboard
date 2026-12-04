import { outageStore } from '../store/outageStore.js';
import {
  animateCountUp,
  escapeHtml,
  formatClockTime,
  formatRelativeTime,
  startViewTransitionSafe,
} from '../utils/webPlatform.js';

export class IdAdminPageView {
  constructor(
    container,
    {
      onAddAccount,
      onEditAccount,
      onToggleStatus,
      onDeleteAccount,
      onGoAdminConsole,
      onConfigureSheetBridge,
      onToast,
    }
  ) {
    this.container = container;
    this.callbacks = {
      onAddAccount,
      onEditAccount,
      onToggleStatus,
      onDeleteAccount,
      onGoAdminConsole,
      onConfigureSheetBridge,
      onToast,
    };
    this.filter = 'all'; // 'all' | 'id-admin' | 'admin' | 'suspended'
    this.searchQuery = '';
    this.abortController = new AbortController();
  }

  mount() {
    this.render();
  }

  refresh(useViewTransition = true) {
    const signedIn = outageStore.isIdAdminSignedIn();
    const currentlyShowingGate = Boolean(this.container.querySelector('#idadmin-signin-form'));
    if (signedIn === currentlyShowingGate) {
      this.render();
      return;
    }
    if (!signedIn) return;
    if (useViewTransition) {
      startViewTransitionSafe(() => this.#patchDirectoryAndAudit());
    } else {
      this.#patchDirectoryAndAudit();
    }
  }

  render() {
    this.abortController.abort();
    this.abortController = new AbortController();

    if (!outageStore.isIdAdminSignedIn()) {
      this.#renderSignInGate();
      return;
    }

    const idAdmin = outageStore.idAdminUser;
    const sheetUrl = outageStore.sheets.idAdminUrl;
    const isStatic = outageStore.isStaticMode();
    const isConnected = outageStore.isSheetConnected();

    this.container.innerHTML = `
      <section class="admin-hero" aria-labelledby="idadmin-page-title">
        <div class="admin-hero-copy">
          <div class="session-pill-row">
            <span class="mono-eyebrow">IDENTITY &amp; ACCESS CONSOLE</span>
            <span class="session-badge" data-role="idadmin" id="idadmin-session-badge">
              <span class="session-dot" aria-hidden="true"></span>
              <span>${escapeHtml(idAdmin.id)} · ${escapeHtml(idAdmin.fullName)}</span>
            </span>
          </div>
          <h1 id="idadmin-page-title">ID Admin Console</h1>
          <p>Add Outage Admins or additional ID Admins, assign or rotate their IDs &amp; passwords, and log every change to the ID Admin Google Sheet.</p>
        </div>

        <div class="admin-hero-actions">
          <button type="button" class="btn btn-ghost btn-sm" id="idadmin-logout-btn">
            Sign out
          </button>
          <button type="button" class="btn btn-subtle" id="idadmin-add-idadmin-btn">
            <svg viewBox="0 0 18 18" fill="none" aria-hidden="true">
              <path d="M9 2.5L14.5 4.7V8.8C14.5 12 12.2 14.6 9 15.5C5.8 14.6 3.5 12 3.5 8.8V4.7L9 2.5Z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/>
              <path d="M9 6.5V11.5M6.5 9H11.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>
            </svg>
            <span>Add ID Admin</span>
          </button>
          <button type="button" class="btn btn-primary" id="idadmin-add-btn">
            <svg viewBox="0 0 18 18" fill="none" aria-hidden="true">
              <path d="M9 3.5V14.5M3.5 9H14.5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
            </svg>
            <span>Add Outage Admin</span>
          </button>
        </div>
      </section>

      <!-- Live ID Admin Google Sheet Connection Strip -->
      <section class="sheet-sync-bar" aria-label="ID Admin Google Sheet connection">
        <div class="sheet-sync-info">
          <span class="sheet-badge sheet-badge-iam ${isConnected ? '' : 'sheet-badge-warn'}" aria-hidden="true">
            <svg viewBox="0 0 20 20" fill="none">
              <path d="M10 2.8L16 5.2V9.8C16 13.4 13.4 16.3 10 17.3C6.6 16.3 4 13.4 4 9.8V5.2L10 2.8Z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/>
              <path d="M7.6 10.2L9.3 11.9L12.8 8.3" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>
            </svg>
          </span>
          <div>
            <div class="sheet-sync-title">
              ${
                isConnected
                  ? isStatic
                    ? 'Google Sheets Webhook Connected ✓'
                    : 'ID Admin Google Sheet Sync Active'
                  : 'GitHub Pages Mode — Connect Google Sheets Bridge'
              }
            </div>
            <div class="sheet-sync-sub" id="idadmin-sheet-count">
              ${
                isConnected
                  ? 'Connected to StatusBoard — ID Admin Log'
                  : 'Static hosting needs a free Apps Script Web App URL to write rows to Google Sheets.'
              }
            </div>
          </div>
        </div>
        <div class="sheet-sync-actions">
          ${
            isStatic
              ? `<button type="button" class="btn ${isConnected ? 'btn-subtle' : 'btn-primary'} btn-sm" id="open-sheet-bridge-btn">
                  ${isConnected ? 'Bridge Settings' : 'Connect Google Sheet'}
                </button>`
              : ''
          }
          <button type="button" class="btn btn-subtle btn-sm" id="idadmin-test-admin-btn">
            Test in Admin Console &rarr;
          </button>
          ${
            sheetUrl
              ? `<a href="${escapeHtml(sheetUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn-subtle btn-sm">
                  Open ID Admin Sheet ↗
                </a>`
              : ''
          }
        </div>
      </section>

      <section class="kpi-strip" aria-label="Admin identity metrics">
        <div class="kpi-tile">
          <span class="kpi-label">ID Admins</span>
          <span class="kpi-num" id="iam-kpi-idadmins" data-current-val="0">0</span>
        </div>
        <div class="kpi-tile">
          <span class="kpi-label">Outage Admins</span>
          <span class="kpi-num" id="iam-kpi-admins" data-current-val="0">0</span>
        </div>
        <div class="kpi-tile" data-tone="ok">
          <span class="kpi-label">Active Access</span>
          <span class="kpi-num" id="iam-kpi-active" data-current-val="0">0</span>
        </div>
        <div class="kpi-tile">
          <span class="kpi-label">Logged to Sheet</span>
          <span class="kpi-num" id="iam-kpi-logged" data-current-val="0">0</span>
        </div>
      </section>

      <section class="admin-toolbar" aria-label="Filter and search admin accounts">
        <div class="filter-tabs" role="tablist" aria-label="Account role filter">
          <button type="button" role="tab" class="filter-tab-btn" data-filter="all" aria-selected="${this.filter === 'all'}">
            All (<span id="iam-tab-all">0</span>)
          </button>
          <button type="button" role="tab" class="filter-tab-btn" data-filter="id-admin" aria-selected="${this.filter === 'id-admin'}">
            ID Admins (<span id="iam-tab-idadmins">0</span>)
          </button>
          <button type="button" role="tab" class="filter-tab-btn" data-filter="admin" aria-selected="${this.filter === 'admin'}">
            Outage Admins (<span id="iam-tab-admins">0</span>)
          </button>
          <button type="button" role="tab" class="filter-tab-btn" data-filter="suspended" aria-selected="${this.filter === 'suspended'}">
            Suspended (<span id="iam-tab-suspended">0</span>)
          </button>
        </div>

        <search class="search-box">
          <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
            <circle cx="9" cy="9" r="5.75" stroke="currentColor" stroke-width="1.6"/>
            <path d="M13.5 13.5L17 17" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>
          </svg>
          <input
            type="search"
            class="search-input"
            id="idadmin-search-input"
            placeholder="Search ID, name, or role..."
            aria-label="Search ID, name, or role"
            enterkeyhint="search"
            value="${escapeHtml(this.searchQuery)}"
          />
        </search>
      </section>

      <section class="admin-list" id="idadmin-directory-list" aria-label="Assigned admin accounts"></section>

      <section class="audit-panel is-open" aria-labelledby="idadmin-audit-heading">
        <div class="section-header" style="margin-top: 28px;">
          <h2 class="section-title" id="idadmin-audit-heading">ID Admin Sheet Audit Trail</h2>
          <span class="section-meta">Real-time mirror of rows appended to ID_Admin_Audit_Log</span>
        </div>
        <div class="audit-feed" id="idadmin-audit-feed"></div>
      </section>
    `;

    this.#bindWorkspaceEvents();
    this.#patchDirectoryAndAudit();
  }

  #renderSignInGate() {
    const { signal } = this.abortController;
    this.container.innerHTML = `
      <section class="auth-gate-wrap" aria-labelledby="idadmin-signin-title">
        <div class="auth-card stagger-in">
          <div class="auth-card-head">
            <span class="mono-eyebrow">RESTRICTED IDENTITY CONSOLE</span>
            <h1 id="idadmin-signin-title">Sign in as ID Admin</h1>
            <p>Authenticate to provision Outage Admins and additional ID Admins, rotate passwords, and audit identity changes in Google Sheets.</p>
          </div>

          <form id="idadmin-signin-form" class="auth-form" method="POST" novalidate>
            <div class="form-field">
              <label for="idadmin-login-id">ID Admin Username</label>
              <input
                type="text"
                id="idadmin-login-id"
                name="adminId"
                required
                autocomplete="username"
                spellcheck="false"
                autocorrect="off"
                autocapitalize="characters"
                enterkeyhint="next"
                placeholder="e.g., IDADMIN-01"
                autofocus
              />
            </div>

            <div class="form-field">
              <label for="idadmin-login-password">Master Password</label>
              <div class="password-input-wrap">
                <input
                  type="password"
                  id="idadmin-login-password"
                  name="password"
                  required
                  autocomplete="current-password"
                  enterkeyhint="done"
                  placeholder="Enter ID Admin password"
                />
                <button type="button" class="pw-toggle-btn" id="idadmin-login-pw-toggle" aria-label="Show password">
                  Show
                </button>
              </div>
            </div>

            <div class="inline-form-alert" id="idadmin-login-error" role="alert" hidden></div>

            <button type="submit" class="btn btn-primary auth-submit-btn" id="idadmin-login-submit">
              Unlock ID Admin Console
            </button>
          </form>

          <div class="auth-helper-box">
            <div class="auth-helper-row">
              <span class="mono-eyebrow">DEMO ID ADMIN CREDENTIALS</span>
              <button type="button" class="text-mini-btn" id="fill-demo-idadmin-btn">Quick fill</button>
            </div>
            <p class="auth-helper-copy">
              ID: <code>IDADMIN-01</code> &nbsp;·&nbsp; Password: <code>MasterID@2026</code>
            </p>
          </div>
        </div>
      </section>
    `;

    const form = this.container.querySelector('#idadmin-signin-form');
    const idInput = this.container.querySelector('#idadmin-login-id');
    const pwInput = this.container.querySelector('#idadmin-login-password');
    const pwToggle = this.container.querySelector('#idadmin-login-pw-toggle');
    const errEl = this.container.querySelector('#idadmin-login-error');
    const submitBtn = this.container.querySelector('#idadmin-login-submit');

    pwToggle.addEventListener(
      'click',
      () => {
        const show = pwInput.type === 'password';
        pwInput.type = show ? 'text' : 'password';
        pwToggle.textContent = show ? 'Hide' : 'Show';
        pwToggle.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
      },
      { signal }
    );

    this.container.querySelector('#fill-demo-idadmin-btn').addEventListener(
      'click',
      () => {
        idInput.value = 'IDADMIN-01';
        pwInput.value = 'MasterID@2026';
        errEl.hidden = true;
        submitBtn.focus();
      },
      { signal }
    );

    form.addEventListener(
      'submit',
      async (e) => {
        e.preventDefault();
        errEl.hidden = true;
        const adminId = idInput.value.trim();
        const password = pwInput.value;
        if (!adminId || !password) {
          errEl.textContent = 'Enter both your ID Admin username and password.';
          errEl.hidden = false;
          return;
        }

        submitBtn.disabled = true;
        submitBtn.textContent = 'Authenticating...';
        try {
          const user = await outageStore.loginIdAdmin(adminId, password);
          this.callbacks.onToast(`Unlocked ID Admin Console (${user.id})`);
          startViewTransitionSafe(() => this.render());
        } catch (err) {
          errEl.textContent = err.message || 'Authentication failed.';
          errEl.hidden = false;
          submitBtn.disabled = false;
          submitBtn.textContent = 'Unlock ID Admin Console';
        }
      },
      { signal }
    );
  }

  #bindWorkspaceEvents() {
    const { signal } = this.abortController;
    this.container.addEventListener(
      'click',
      async (e) => {
        if (e.target.closest('#idadmin-add-btn')) {
          this.callbacks.onAddAccount('admin');
          return;
        }

        if (e.target.closest('#idadmin-add-idadmin-btn')) {
          this.callbacks.onAddAccount('id-admin');
          return;
        }

        if (e.target.closest('#open-sheet-bridge-btn')) {
          this.callbacks.onConfigureSheetBridge?.();
          return;
        }

        if (e.target.closest('#idadmin-test-admin-btn')) {
          this.callbacks.onGoAdminConsole();
          return;
        }

        if (e.target.closest('#idadmin-logout-btn')) {
          await outageStore.logoutIdAdmin();
          this.callbacks.onToast('Signed out of ID Admin Console');
          startViewTransitionSafe(() => this.render());
          return;
        }

        const tab = e.target.closest('.filter-tab-btn');
        if (tab) {
          this.filter = tab.dataset.filter;
          this.container.querySelectorAll('.filter-tab-btn').forEach((btn) => {
            btn.setAttribute('aria-selected', String(btn.dataset.filter === this.filter));
          });
          startViewTransitionSafe(() => this.#patchDirectoryAndAudit());
          return;
        }

        const editBtn = e.target.closest('[data-iam-action="edit"]');
        if (editBtn) {
          this.callbacks.onEditAccount(editBtn.dataset.id, editBtn.dataset.type);
          return;
        }

        const toggleBtn = e.target.closest('[data-iam-action="toggle"]');
        if (toggleBtn && !toggleBtn.disabled) {
          this.callbacks.onToggleStatus(
            toggleBtn.dataset.id,
            toggleBtn.dataset.type,
            toggleBtn.dataset.nextStatus
          );
          return;
        }

        const deleteBtn = e.target.closest('[data-iam-action="delete"]');
        if (deleteBtn && !deleteBtn.disabled) {
          this.callbacks.onDeleteAccount(deleteBtn.dataset.id, deleteBtn.dataset.type);
        }
      },
      { signal }
    );

    const searchInput = this.container.querySelector('#idadmin-search-input');
    if (searchInput) {
      searchInput.addEventListener(
        'input',
        (e) => {
          this.searchQuery = e.target.value;
          this.#patchDirectoryAndAudit();
        },
        { signal }
      );
    }
  }

  #patchDirectoryAndAudit() {
    const idAdmins = outageStore.idAdmins || [];
    const outageAdmins = outageStore.admins || [];
    const all = outageStore.getAllManagedAccounts();
    const active = all.filter((a) => a.status === 'active');
    const suspended = all.filter((a) => a.status === 'suspended');
    const auditLog = outageStore.idAdminAuditLog || [];

    const sessionBadge = this.container.querySelector('#idadmin-session-badge span:last-child');
    if (sessionBadge && outageStore.idAdminUser) {
      sessionBadge.textContent = `${outageStore.idAdminUser.id} · ${outageStore.idAdminUser.fullName}`;
    }

    animateCountUp(this.container.querySelector('#iam-kpi-idadmins'), idAdmins.length);
    animateCountUp(this.container.querySelector('#iam-kpi-admins'), outageAdmins.length);
    animateCountUp(this.container.querySelector('#iam-kpi-active'), active.length);
    animateCountUp(this.container.querySelector('#iam-kpi-logged'), auditLog.length);

    const sheetSub = this.container.querySelector('#idadmin-sheet-count');
    if (sheetSub) {
      if (!outageStore.isSheetConnected()) {
        sheetSub.textContent =
          'Static hosting needs a free Apps Script Web App URL to write rows to Google Sheets.';
      } else {
        const synced = auditLog.filter((e) => e.sheetSynced).length;
        sheetSub.textContent =
          auditLog.length > 0
            ? `${synced}/${auditLog.length} credential changes synced to StatusBoard — ID Admin Log`
            : 'Connected to StatusBoard — ID Admin Log · Ready to log next change';
      }
    }

    const setTxt = (sel, val) => {
      const el = this.container.querySelector(sel);
      if (el) el.textContent = String(val);
    };
    setTxt('#iam-tab-all', all.length);
    setTxt('#iam-tab-idadmins', idAdmins.length);
    setTxt('#iam-tab-admins', outageAdmins.length);
    setTxt('#iam-tab-suspended', suspended.length);

    let items = all;
    if (this.filter === 'id-admin') items = idAdmins;
    else if (this.filter === 'admin') items = outageAdmins;
    else if (this.filter === 'suspended') items = suspended;

    const q = this.searchQuery.trim().toLowerCase();
    if (q) {
      items = items.filter(
        (a) =>
          a.id.toLowerCase().includes(q) ||
          a.fullName.toLowerCase().includes(q) ||
          (a.role || '').toLowerCase().includes(q)
      );
    }

    const listEl = this.container.querySelector('#idadmin-directory-list');
    if (listEl) {
      if (items.length === 0) {
        listEl.innerHTML = `
          <div class="all-clear-card">
            <h2>No matching accounts</h2>
            <p>Add a new Outage Admin or ID Admin, or adjust your filter to view assigned accounts.</p>
          </div>
        `;
      } else {
        listEl.innerHTML = items.map((acc, idx) => this.#renderAccountCard(acc, idx)).join('');
      }
    }

    const auditFeed = this.container.querySelector('#idadmin-audit-feed');
    if (auditFeed) {
      if (auditLog.length === 0) {
        auditFeed.innerHTML = `
          <div class="audit-empty">
            No identity changes logged in this session yet. Add an Admin or ID Admin above to append a live row to the ID Admin Google Sheet.
          </div>
        `;
      } else {
        auditFeed.innerHTML = auditLog
          .slice(0, 14)
          .map(
            (entry) => `
            <div class="audit-row">
              <div class="audit-row-top">
                <span class="audit-action-tag" data-action="${escapeHtml(entry.action)}">${escapeHtml(entry.action)}</span>
                <span class="mono-code">${escapeHtml(entry.adminId)}</span>
                ${
                  entry.previousAdminId && entry.previousAdminId !== '-'
                    ? `<span class="mono-code">(was ${escapeHtml(entry.previousAdminId)})</span>`
                    : ''
                }
                <span class="audit-title">${escapeHtml(entry.fullName)}</span>
                <span class="sheet-status-pill" data-synced="${entry.sheetSynced}">
                  ${entry.sheetSynced ? 'Logged to Sheet ✓' : 'Local only'}
                </span>
              </div>
              <p class="audit-row-msg">${escapeHtml(entry.passwordEvent)} · Status: ${escapeHtml(entry.accountStatus)} · Role: ${escapeHtml(entry.role)}</p>
              <div class="audit-row-meta">
                <span>Performed by ${escapeHtml(entry.performedBy)}</span>
                <span>${escapeHtml(formatClockTime(entry.timestamp))} · ${escapeHtml(entry.logId)}</span>
              </div>
            </div>
          `
          )
          .join('');
      }
    }
  }

  #renderAccountCard(account, idx) {
    const isIdAdmin = account.accountType === 'id-admin';
    const isActive = account.status === 'active';
    const nextStatus = isActive ? 'suspended' : 'active';
    const isSelf =
      isIdAdmin &&
      outageStore.idAdminUser &&
      account.id.toUpperCase() === outageStore.idAdminUser.id.toUpperCase();

    return `
      <article
        class="admin-incident-card iam-account-card stagger-in"
        style="view-transition-name: iam-${escapeHtml(account.accountType)}-${escapeHtml(account.id)}; --stagger-index: ${idx};"
        data-account-type="${escapeHtml(account.accountType)}"
        data-state="${isActive ? 'resolved' : 'active'}"
        data-severity="${isActive ? 'minor' : 'major'}"
      >
        <div class="admin-card-stripe" aria-hidden="true"></div>
        <div class="admin-card-body">
          <div class="admin-card-head">
            <div>
              <div class="folio-badges" style="margin-bottom: 6px;">
                <span class="iam-id-badge" data-type="${escapeHtml(account.accountType)}">${escapeHtml(account.id)}</span>
                <span class="iam-type-pill" data-type="${escapeHtml(account.accountType)}">
                  ${isIdAdmin ? 'ID Admin' : 'Outage Admin'}
                </span>
                <span class="severity-tag" data-severity="${isActive ? 'resolved' : 'major'}">
                  ${isActive ? 'Active' : 'Suspended'}
                </span>
                ${isSelf ? `<span class="iam-you-badge">You</span>` : ''}
                <span class="mono-code">Key fp:${escapeHtml(account.fingerprint || '00000000')}</span>
              </div>
              <h3 class="iam-card-name">${escapeHtml(account.fullName)}</h3>
              <p class="iam-card-role">${escapeHtml(account.role || (isIdAdmin ? 'ID Administrator' : 'Outage Admin'))}</p>
            </div>
            <div class="iam-card-timestamps">
              <span class="folio-duration">Password set ${escapeHtml(formatRelativeTime(account.passwordUpdatedAt || account.updatedAt))}</span>
            </div>
          </div>

          <div class="admin-card-controls">
            <span class="mono-code">Created ${escapeHtml(formatClockTime(account.createdAt))}</span>

            <div class="admin-action-row">
              <button
                type="button"
                class="btn btn-subtle btn-sm"
                data-iam-action="edit"
                data-id="${escapeHtml(account.id)}"
                data-type="${escapeHtml(account.accountType)}"
              >
                Change ID / Password
              </button>
              <button
                type="button"
                class="btn ${isActive ? 'btn-subtle' : 'btn-resolve'} btn-sm"
                data-iam-action="toggle"
                data-id="${escapeHtml(account.id)}"
                data-type="${escapeHtml(account.accountType)}"
                data-next-status="${nextStatus}"
                ${isSelf ? 'disabled title="You cannot suspend your own active ID Admin account"' : ''}
              >
                ${isActive ? 'Suspend' : 'Activate'}
              </button>
              <button
                type="button"
                class="btn btn-danger-ghost btn-sm"
                data-iam-action="delete"
                data-id="${escapeHtml(account.id)}"
                data-type="${escapeHtml(account.accountType)}"
                ${isSelf ? 'disabled title="You cannot remove your own active ID Admin account"' : ''}
              >
                Remove
              </button>
            </div>
          </div>
        </div>
      </article>
    `;
  }

  destroy() {
    this.abortController.abort();
  }
}
