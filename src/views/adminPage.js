import { outageStore } from '../store/outageStore.js';
import {
  animateCountUp,
  escapeHtml,
  formatClockTime,
  formatDuration,
  formatRelativeTime,
  startViewTransitionSafe,
} from '../utils/webPlatform.js';

export class AdminPageView {
  constructor(
    container,
    {
      onAdd,
      onEdit,
      onCloseOutage,
      onReopen,
      onDelete,
      onPreview,
      onStageChange,
      onResetDemo,
      onGoIdAdmin,
      onConfigureSheetBridge,
      onToast,
    }
  ) {
    this.container = container;
    this.callbacks = {
      onAdd,
      onEdit,
      onCloseOutage,
      onReopen,
      onDelete,
      onPreview,
      onStageChange,
      onResetDemo,
      onGoIdAdmin,
      onConfigureSheetBridge,
      onToast,
    };
    this.filter = 'active';
    this.searchQuery = '';
    this.auditOpen = true;
    this.abortController = new AbortController();
  }

  mount() {
    this.render();
  }

  refresh(useViewTransition = true) {
    const signedIn = outageStore.isAdminSignedIn();
    const currentlyShowingGate = Boolean(this.container.querySelector('#admin-signin-form'));
    if (signedIn === currentlyShowingGate) {
      this.render();
      return;
    }
    if (!signedIn) return;
    if (useViewTransition) {
      startViewTransitionSafe(() => this.#patchAdminListAndMetrics());
    } else {
      this.#patchAdminListAndMetrics();
    }
  }

  render() {
    this.abortController.abort();
    this.abortController = new AbortController();

    if (!outageStore.isAdminSignedIn()) {
      this.#renderSignInGate();
      return;
    }

    const admin = outageStore.adminUser;
    const sheetUrl = outageStore.sheets.outageAuditUrl;
    const isStatic = outageStore.isStaticMode();
    const isConnected = outageStore.isSheetConnected();

    this.container.innerHTML = `
      <section class="admin-hero" aria-labelledby="admin-page-title">
        <div class="admin-hero-copy">
          <div class="session-pill-row">
            <span class="mono-eyebrow">OUTAGE ADMIN CONSOLE</span>
            <span class="session-badge" title="Signed in administrator">
              <span class="session-dot" aria-hidden="true"></span>
              <span>${escapeHtml(admin.id)} · ${escapeHtml(admin.fullName)}</span>
            </span>
          </div>
          <h1 id="admin-page-title">Manage Outages</h1>
          <p>Every outage addition, status edit, stage update, and closure is logged to your Outage Audit Log.</p>
        </div>

        <div class="admin-hero-actions">
          <button type="button" class="btn btn-ghost btn-sm" id="admin-logout-btn">
            Sign out
          </button>
          <button type="button" class="btn btn-subtle btn-sm" id="admin-reset-demo-btn" title="Restore sample outages">
            Reset demo
          </button>
          <button type="button" class="btn btn-primary" id="admin-add-outage-btn">
            <svg viewBox="0 0 18 18" fill="none" aria-hidden="true">
              <path d="M9 3.5V14.5M3.5 9H14.5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
            </svg>
            <span>Declare Outage</span>
          </button>
        </div>
      </section>

      <!-- Live Google Sheet Audit Connection Strip -->
      <section class="sheet-sync-bar" id="admin-sheet-sync-bar" aria-label="Google Sheets outage audit log connection">
        <div class="sheet-sync-info">
          <span class="sheet-badge ${isConnected ? '' : 'sheet-badge-warn'}" id="admin-sheet-badge" aria-hidden="true">
            <svg viewBox="0 0 20 20" fill="none">
              <rect x="3" y="3" width="14" height="14" rx="2.5" stroke="currentColor" stroke-width="1.6"/>
              <path d="M3 8H17M8.5 8V17" stroke="currentColor" stroke-width="1.5"/>
            </svg>
          </span>
          <div>
            <div class="sheet-sync-title" id="admin-sheet-title">
              ${
                isConnected
                  ? isStatic
                    ? 'Google Sheets Webhook Connected ✓'
                    : 'Google Sheet Audit Logging Active'
                  : 'GitHub Pages Mode — Connect Google Sheets Bridge'
              }
            </div>
            <div class="sheet-sync-sub" id="outage-sheet-count">
              ${
                isConnected
                  ? 'Connected to StatusBoard — Outage Audit Log'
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
          <button type="button" class="btn btn-subtle btn-sm" id="toggle-outage-audit-btn" aria-expanded="${this.auditOpen}">
            ${this.auditOpen ? 'Hide live log' : 'Show live log'}
          </button>
          ${
            sheetUrl
              ? `<a href="${escapeHtml(sheetUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn-subtle btn-sm">
                  Open Google Sheet ↗
                </a>`
              : ''
          }
        </div>
      </section>

      <section class="kpi-strip" aria-label="Outage metrics">
        <div class="kpi-tile" data-tone="alert">
          <span class="kpi-label">Prevailing Active</span>
          <span class="kpi-num" id="kpi-active" data-current-val="0">0</span>
        </div>
        <div class="kpi-tile" data-tone="critical">
          <span class="kpi-label">Major / Critical</span>
          <span class="kpi-num" id="kpi-severe" data-current-val="0">0</span>
        </div>
        <div class="kpi-tile" data-tone="ok">
          <span class="kpi-label">Closed &amp; Resolved</span>
          <span class="kpi-num" id="kpi-resolved" data-current-val="0">0</span>
        </div>
        <div class="kpi-tile">
          <span class="kpi-label">Logged to Sheet</span>
          <span class="kpi-num" id="kpi-logged" data-current-val="0">0</span>
        </div>
      </section>

      <section class="admin-toolbar" aria-label="Filter and search outages">
        <div class="filter-tabs" role="tablist" aria-label="Outage status filter">
          <button
            type="button"
            role="tab"
            class="filter-tab-btn"
            data-filter="active"
            aria-selected="${this.filter === 'active'}"
          >
            Prevailing (<span id="tab-count-active">0</span>)
          </button>
          <button
            type="button"
            role="tab"
            class="filter-tab-btn"
            data-filter="resolved"
            aria-selected="${this.filter === 'resolved'}"
          >
            Closed (<span id="tab-count-resolved">0</span>)
          </button>
          <button
            type="button"
            role="tab"
            class="filter-tab-btn"
            data-filter="all"
            aria-selected="${this.filter === 'all'}"
          >
            All (<span id="tab-count-all">0</span>)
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
            id="admin-search-input"
            placeholder="Search outages or systems..."
            aria-label="Search outages or systems"
            enterkeyhint="search"
            value="${escapeHtml(this.searchQuery)}"
          />
        </search>
      </section>

      <section class="admin-list" id="admin-outages-list" aria-label="Outage records"></section>

      <!-- Live Google Sheets Outage Audit Trail -->
      <section class="audit-panel ${this.auditOpen ? 'is-open' : ''}" id="outage-audit-panel" ${this.auditOpen ? '' : 'hidden'} aria-labelledby="outage-audit-heading">
        <div class="section-header" style="margin-top: 28px;">
          <h2 class="section-title" id="outage-audit-heading">Outage Sheet Audit Trail</h2>
          <span class="section-meta">Real-time mirror of rows appended to Outage_Updates_Log</span>
        </div>
        <div class="audit-feed" id="outage-audit-feed"></div>
      </section>
    `;

    this.#bindWorkspaceEvents();
    this.#patchAdminListAndMetrics();
  }

  #renderSignInGate() {
    const { signal } = this.abortController;
    this.container.innerHTML = `
      <section class="auth-gate-wrap" aria-labelledby="admin-signin-title">
        <div class="auth-card stagger-in">
          <div class="auth-card-head">
            <span class="mono-eyebrow">OUTAGE ADMIN ACCESS</span>
            <h1 id="admin-signin-title">Sign in to Admin Console</h1>
            <p>Enter the Admin ID and password assigned by your ID Admin to publish or update customer outages.</p>
          </div>

          <form id="admin-signin-form" class="auth-form" method="POST" novalidate>
            <div class="form-field">
              <label for="admin-login-id">Admin ID</label>
              <input
                type="text"
                id="admin-login-id"
                name="adminId"
                required
                autocomplete="username"
                spellcheck="false"
                autocorrect="off"
                autocapitalize="characters"
                enterkeyhint="next"
                placeholder="e.g., ADM-101"
                autofocus
              />
            </div>

            <div class="form-field">
              <label for="admin-login-password">Password</label>
              <div class="password-input-wrap">
                <input
                  type="password"
                  id="admin-login-password"
                  name="password"
                  required
                  autocomplete="current-password"
                  enterkeyhint="done"
                  placeholder="Enter assigned password"
                />
                <button type="button" class="pw-toggle-btn" id="admin-login-pw-toggle" aria-label="Show password">
                  Show
                </button>
              </div>
            </div>

            <div class="inline-form-alert" id="admin-login-error" role="alert" hidden></div>

            <button type="submit" class="btn btn-primary auth-submit-btn" id="admin-login-submit">
              Sign in as Admin
            </button>
          </form>

          <div class="auth-helper-box">
            <div class="auth-helper-row">
              <span class="mono-eyebrow">DEMO ADMIN CREDENTIALS</span>
              <button type="button" class="text-mini-btn" id="fill-demo-admin-btn">Quick fill</button>
            </div>
            <p class="auth-helper-copy">
              ID: <code>ADM-101</code> &nbsp;·&nbsp; Password: <code>Status@2026</code>
            </p>
            <p class="auth-helper-note">
              Need to create a new Admin ID or change a password?
              <button type="button" class="inline-link-btn" id="goto-idadmin-link">Open ID Admin Console &rarr;</button>
            </p>
          </div>
        </div>
      </section>
    `;

    const form = this.container.querySelector('#admin-signin-form');
    const idInput = this.container.querySelector('#admin-login-id');
    const pwInput = this.container.querySelector('#admin-login-password');
    const pwToggle = this.container.querySelector('#admin-login-pw-toggle');
    const errEl = this.container.querySelector('#admin-login-error');
    const submitBtn = this.container.querySelector('#admin-login-submit');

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

    this.container.querySelector('#fill-demo-admin-btn').addEventListener(
      'click',
      () => {
        idInput.value = 'ADM-101';
        pwInput.value = 'Status@2026';
        errEl.hidden = true;
        submitBtn.focus();
      },
      { signal }
    );

    this.container.querySelector('#goto-idadmin-link').addEventListener(
      'click',
      () => this.callbacks.onGoIdAdmin(),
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
          errEl.textContent = 'Enter both your Admin ID and password.';
          errEl.hidden = false;
          return;
        }

        submitBtn.disabled = true;
        submitBtn.textContent = 'Verifying credentials...';
        try {
          const admin = await outageStore.loginAdmin(adminId, password);
          this.callbacks.onToast(`Signed in as ${admin.id} (${admin.fullName})`);
          startViewTransitionSafe(() => this.render());
        } catch (err) {
          errEl.textContent = err.message || 'Sign in failed.';
          errEl.hidden = false;
          submitBtn.disabled = false;
          submitBtn.textContent = 'Sign in as Admin';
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
        if (e.target.closest('#admin-add-outage-btn')) {
          this.callbacks.onAdd();
          return;
        }

        if (e.target.closest('#admin-reset-demo-btn')) {
          this.callbacks.onResetDemo();
          return;
        }

        if (e.target.closest('#open-sheet-bridge-btn')) {
          this.callbacks.onConfigureSheetBridge?.();
          return;
        }

        if (e.target.closest('#admin-logout-btn')) {
          await outageStore.logoutAdmin();
          this.callbacks.onToast('Signed out of Admin Console');
          startViewTransitionSafe(() => this.render());
          return;
        }

        const toggleAudit = e.target.closest('#toggle-outage-audit-btn');
        if (toggleAudit) {
          this.auditOpen = !this.auditOpen;
          toggleAudit.setAttribute('aria-expanded', String(this.auditOpen));
          toggleAudit.textContent = this.auditOpen ? 'Hide live log' : 'Show live log';
          const panel = this.container.querySelector('#outage-audit-panel');
          if (panel) {
            panel.hidden = !this.auditOpen;
            panel.classList.toggle('is-open', this.auditOpen);
          }
          return;
        }

        const tab = e.target.closest('.filter-tab-btn');
        if (tab) {
          this.filter = tab.dataset.filter;
          this.container.querySelectorAll('.filter-tab-btn').forEach((btn) => {
            btn.setAttribute('aria-selected', String(btn.dataset.filter === this.filter));
          });
          startViewTransitionSafe(() => this.#patchAdminListAndMetrics());
          return;
        }

        const stageBtn = e.target.closest('.stage-step-btn');
        if (stageBtn) {
          this.callbacks.onStageChange(stageBtn.dataset.id, stageBtn.dataset.stage);
          return;
        }

        const editBtn = e.target.closest('[data-action="edit"]');
        if (editBtn) {
          this.callbacks.onEdit(editBtn.dataset.id);
          return;
        }

        const closeBtn = e.target.closest('[data-action="close"]');
        if (closeBtn) {
          this.callbacks.onCloseOutage(closeBtn.dataset.id);
          return;
        }

        const reopenBtn = e.target.closest('[data-action="reopen"]');
        if (reopenBtn) {
          this.callbacks.onReopen(reopenBtn.dataset.id);
          return;
        }

        const deleteBtn = e.target.closest('[data-action="delete"]');
        if (deleteBtn) {
          this.callbacks.onDelete(deleteBtn.dataset.id);
          return;
        }

        const previewBtn = e.target.closest('[data-action="preview"]');
        if (previewBtn) {
          this.callbacks.onPreview(previewBtn.dataset.id);
        }
      },
      { signal }
    );

    const searchInput = this.container.querySelector('#admin-search-input');
    if (searchInput) {
      searchInput.addEventListener(
        'input',
        (e) => {
          this.searchQuery = e.target.value;
          this.#patchAdminListAndMetrics();
        },
        { signal }
      );
    }
  }

  #patchAdminListAndMetrics() {
    const all = outageStore.getAll();
    const active = all.filter((o) => o.status === 'active');
    const resolved = all.filter((o) => o.status === 'resolved');
    const severe = active.filter((o) => o.severity === 'major' || o.severity === 'critical');
    const auditLog = outageStore.outageAuditLog || [];

    animateCountUp(this.container.querySelector('#kpi-active'), active.length);
    animateCountUp(this.container.querySelector('#kpi-severe'), severe.length);
    animateCountUp(this.container.querySelector('#kpi-resolved'), resolved.length);
    animateCountUp(this.container.querySelector('#kpi-logged'), auditLog.length);

    const sheetSub = this.container.querySelector('#outage-sheet-count');
    if (sheetSub) {
      if (!outageStore.isSheetConnected()) {
        sheetSub.textContent =
          'Static hosting needs a free Apps Script Web App URL to write rows to Google Sheets.';
      } else {
        const syncedCount = auditLog.filter((e) => e.sheetSynced).length;
        sheetSub.textContent =
          auditLog.length > 0
            ? `${syncedCount}/${auditLog.length} recent edits synced to StatusBoard — Outage Audit Log`
            : 'Connected to StatusBoard — Outage Audit Log · Ready to log next update';
      }
    }

    const setTxt = (sel, val) => {
      const el = this.container.querySelector(sel);
      if (el) el.textContent = String(val);
    };
    setTxt('#tab-count-active', active.length);
    setTxt('#tab-count-resolved', resolved.length);
    setTxt('#tab-count-all', all.length);

    let items = all;
    if (this.filter === 'active') items = active;
    else if (this.filter === 'resolved') items = resolved;

    const q = this.searchQuery.trim().toLowerCase();
    if (q) {
      items = items.filter(
        (o) =>
          o.title.toLowerCase().includes(q) ||
          o.id.toLowerCase().includes(q) ||
          o.statusMessage.toLowerCase().includes(q) ||
          o.services.some((s) => s.toLowerCase().includes(q))
      );
    }

    const listEl = this.container.querySelector('#admin-outages-list');
    if (listEl) {
      if (items.length === 0) {
        listEl.innerHTML = `
          <div class="all-clear-card">
            <h2>${
              q
                ? 'No matching outages'
                : this.filter === 'active'
                  ? 'No prevailing outages'
                  : 'No outages in this view'
            }</h2>
            <p>
              ${
                q
                  ? 'Try clearing your search query or switching tabs.'
                  : this.filter === 'active'
                    ? 'Everything is green for customers. Click "Declare Outage" whenever you need to communicate an active disruption.'
                    : 'Resolved outages will appear here once closed.'
              }
            </p>
            ${
              this.filter === 'active' && !q
                ? `<button type="button" class="btn btn-primary btn-sm" id="empty-declare-btn">+ Declare Outage</button>`
                : ''
            }
          </div>
        `;
        const emptyAdd = listEl.querySelector('#empty-declare-btn');
        if (emptyAdd) emptyAdd.addEventListener('click', () => this.callbacks.onAdd());
      } else {
        listEl.innerHTML = items.map((incident, idx) => this.#renderAdminCard(incident, idx)).join('');
      }
    }

    // Render Live Outage Audit Log
    const auditFeed = this.container.querySelector('#outage-audit-feed');
    if (auditFeed) {
      if (auditLog.length === 0) {
        auditFeed.innerHTML = `
          <div class="audit-empty">
            No outage edits logged in this session yet. Add, edit, advance, or close an outage above to append a live row to the Google Sheet.
          </div>
        `;
      } else {
        auditFeed.innerHTML = auditLog
          .slice(0, 12)
          .map(
            (entry) => `
            <div class="audit-row">
              <div class="audit-row-top">
                <span class="audit-action-tag" data-action="${escapeHtml(entry.action)}">${escapeHtml(entry.action)}</span>
                <span class="mono-code">${escapeHtml(entry.outageId)}</span>
                <span class="audit-title">${escapeHtml(entry.title)}</span>
                <span class="sheet-status-pill" data-synced="${entry.sheetSynced}">
                  ${entry.sheetSynced ? 'Logged to Sheet ✓' : 'Local only'}
                </span>
              </div>
              <p class="audit-row-msg">${escapeHtml(entry.statusMessage)}</p>
              <div class="audit-row-meta">
                <span>By ${escapeHtml(entry.adminId)} (${escapeHtml(entry.adminName)})</span>
                <span>${escapeHtml(formatClockTime(entry.timestamp))} · ${escapeHtml(entry.logId)}</span>
              </div>
            </div>
          `
          )
          .join('');
      }
    }
  }

  #renderAdminCard(incident, idx) {
    const isResolved = incident.status === 'resolved';
    const sevAttr = isResolved ? 'resolved' : incident.severity;
    const sevLabel = isResolved ? 'Resolved' : incident.severity;

    const servicesHtml = incident.services
      .map((s) => `<span class="service-tag">${escapeHtml(s)}</span>`)
      .join('');

    const stageStepperHtml = !isResolved
      ? `
        <div class="stage-stepper" role="group" aria-label="Quick stage selector for ${escapeHtml(incident.id)}">
          ${['investigating', 'identified', 'monitoring']
            .map(
              (st) => `
              <button
                type="button"
                class="stage-step-btn"
                data-id="${escapeHtml(incident.id)}"
                data-stage="${st}"
                aria-pressed="${incident.stage === st}"
              >
                ${st.charAt(0).toUpperCase() + st.slice(1)}
              </button>
            `
            )
            .join('')}
        </div>
      `
      : `<span class="mono-code">Closed ${escapeHtml(formatRelativeTime(incident.resolvedAt || incident.updatedAt))} · Duration ${escapeHtml(formatDuration(incident.createdAt, incident.resolvedAt))}</span>`;

    return `
      <article
        class="admin-incident-card stagger-in"
        style="view-transition-name: admin-${escapeHtml(incident.id)}; --stagger-index: ${idx};"
        data-severity="${escapeHtml(incident.severity)}"
        data-state="${escapeHtml(incident.status)}"
      >
        <div class="admin-card-stripe" aria-hidden="true"></div>
        <div class="admin-card-body">
          <div class="admin-card-head">
            <div>
              <div class="folio-badges" style="margin-bottom: 6px;">
                <span class="mono-code">${escapeHtml(incident.id)}</span>
                <span class="severity-tag" data-severity="${escapeHtml(sevAttr)}">${escapeHtml(sevLabel)}</span>
                <span class="folio-duration">
                  ${
                    isResolved
                      ? `${incident.updates.length} updates`
                      : `Active ${escapeHtml(formatDuration(incident.createdAt))} · Updated ${escapeHtml(formatRelativeTime(incident.updatedAt))}`
                  }
                </span>
              </div>
              <button
                type="button"
                class="admin-card-title-btn"
                data-action="preview"
                data-id="${escapeHtml(incident.id)}"
                title="Preview customer view"
              >
                ${escapeHtml(incident.title)}
              </button>
            </div>
            <div class="service-tag-list">${servicesHtml}</div>
          </div>

          <div class="admin-card-message">${escapeHtml(incident.statusMessage)}</div>

          <div class="admin-card-controls">
            ${stageStepperHtml}

            <div class="admin-action-row">
              <button
                type="button"
                class="btn btn-subtle btn-sm"
                data-action="preview"
                data-id="${escapeHtml(incident.id)}"
              >
                Customer view
              </button>
              ${
                !isResolved
                  ? `
                    <button
                      type="button"
                      class="btn btn-subtle btn-sm"
                      data-action="edit"
                      data-id="${escapeHtml(incident.id)}"
                    >
                      Edit / Update
                    </button>
                    <button
                      type="button"
                      class="btn btn-resolve btn-sm"
                      data-action="close"
                      data-id="${escapeHtml(incident.id)}"
                    >
                      Close Outage
                    </button>
                  `
                  : `
                    <button
                      type="button"
                      class="btn btn-subtle btn-sm"
                      data-action="reopen"
                      data-id="${escapeHtml(incident.id)}"
                    >
                      Reopen
                    </button>
                    <button
                      type="button"
                      class="btn btn-danger-ghost btn-sm"
                      data-action="delete"
                      data-id="${escapeHtml(incident.id)}"
                    >
                      Delete
                    </button>
                  `
              }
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
