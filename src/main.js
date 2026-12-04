import './styles/tokens.css';
import './styles/motion.css';
import './styles/app.css';

import { outageStore } from './store/outageStore.js';
import { StatusPageView } from './views/statusPage.js';
import { AdminPageView } from './views/adminPage.js';
import { IdAdminPageView } from './views/idAdminPage.js';
import { ModalsController } from './components/modals.js';
import {
  canTransitionDisplay,
  formatRelativeTime,
  startViewTransitionSafe,
} from './utils/webPlatform.js';

const THEME_KEY = 'statusboard.theme.v1';
const ROUTE_ORDER = { status: 0, admin: 1, 'id-admin': 2 };

class StatusBoardApp {
  constructor() {
    this.mainEl = document.getElementById('app-main');
    this.switcherThumb = document.getElementById('switcher-thumb');
    this.statusNavBtn = document.getElementById('nav-status-btn');
    this.adminNavBtn = document.getElementById('nav-admin-btn');
    this.idAdminNavBtn = document.getElementById('nav-idadmin-btn');
    this.navActiveCount = document.getElementById('nav-active-count');
    this.headerHealthTag = document.getElementById('header-health-tag');
    this.footerSwitchLink = document.getElementById('footer-switch-link');
    this.footerLastSync = document.getElementById('footer-last-sync');
    this.toastRegion = document.getElementById('toast-region');

    this.currentRoute = null;
    this.activeView = null;

    this.modals = new ModalsController({
      onToast: (message, options) => this.showToast(message, options),
      onStoreMutated: () => this.#refreshCurrentView(true),
    });

    this.#initTheme();
    this.#bindGlobalNavigation();
    this.#subscribeStore();
    this.#startLiveClockTicker();
    this.#boot();
  }

  async #boot() {
    try {
      await outageStore.init();
    } catch {
      this.showToast('Unable to reach StatusBoard backend server');
    }

    const initial = this.#parseRoute();
    this.navigate(initial.route, { animate: false, incidentId: initial.incidentId });
  }

  #initTheme() {
    const saved = localStorage.getItem(THEME_KEY);
    const preferred =
      saved || (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
    this.#applyTheme(preferred);

    const toggleBtn = document.getElementById('theme-toggle-btn');
    toggleBtn.addEventListener('click', () => {
      const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
      this.#applyTheme(next);
      try {
        localStorage.setItem(THEME_KEY, next);
      } catch {
        // ignore
      }
      if (this.activeView?.horizonController) {
        this.activeView.horizonController.renderOnce();
      }
    });
  }

  #applyTheme(theme) {
    document.documentElement.dataset.theme = theme;
    const toggleBtn = document.getElementById('theme-toggle-btn');
    if (toggleBtn) {
      toggleBtn.setAttribute(
        'aria-label',
        theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'
      );
    }
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', theme === 'dark' ? '#13161b' : '#f7f5f0');
    }
  }

  #parseRoute() {
    const raw = window.location.hash.replace(/^#\/?/, '');
    const [pathPart, queryPart] = raw.split('?');
    let route = 'status';
    if (pathPart === 'admin') route = 'admin';
    else if (pathPart === 'id-admin') route = 'id-admin';
    const params = new URLSearchParams(queryPart || '');
    return {
      route,
      incidentId: params.get('incident'),
    };
  }

  #bindGlobalNavigation() {
    this.statusNavBtn.addEventListener('click', () => this.navigate('status'));
    this.adminNavBtn.addEventListener('click', () => this.navigate('admin'));
    this.idAdminNavBtn.addEventListener('click', () => this.navigate('id-admin'));

    document.getElementById('brand-link').addEventListener('click', (e) => {
      e.preventDefault();
      this.navigate('status');
    });

    this.footerSwitchLink.addEventListener('click', () => {
      if (this.currentRoute === 'status') this.navigate('admin');
      else if (this.currentRoute === 'admin') this.navigate('id-admin');
      else this.navigate('status');
    });

    window.addEventListener('hashchange', () => {
      const parsed = this.#parseRoute();
      if (parsed.route !== this.currentRoute) {
        this.navigate(parsed.route, { updateHash: false, incidentId: parsed.incidentId });
      } else if (parsed.incidentId) {
        this.modals.openIncidentDetail(parsed.incidentId);
      }
    });

    window.addEventListener('resize', () => this.#positionSwitcherThumb(false));
  }

  #subscribeStore() {
    outageStore.subscribe((_outages, meta) => {
      this.#syncChromeIndicators();
      this.modals.refreshOpenDetailIfNeeded();

      if (meta?.source === 'remote') {
        this.#refreshCurrentView(true);
        if (meta.summary) {
          this.showToast(`Live update: ${meta.summary}`);
        }
      } else if (meta?.source === 'auth' || meta?.source === 'id-auth') {
        this.#refreshCurrentView(false);
      } else if (meta?.source === 'config') {
        if (this.activeView?.render) this.activeView.render();
      }
    });
    this.#syncChromeIndicators();
  }

  #startLiveClockTicker() {
    setInterval(() => {
      this.#syncChromeIndicators();
      if (this.currentRoute === 'status') {
        outageStore.loadPublicStatus({ silent: true }).then(() => this.#refreshCurrentView(false));
      } else {
        this.#refreshCurrentView(false);
      }
    }, 30_000);
  }

  #syncChromeIndicators() {
    const active = outageStore.getActive();
    const health = outageStore.getOverallHealth();

    if (this.navActiveCount) {
      this.navActiveCount.textContent = String(active.length);
      this.navActiveCount.dataset.zero = String(active.length === 0);
      this.navActiveCount.setAttribute('aria-label', `${active.length} active outages`);
    }

    if (this.headerHealthTag) {
      const labels = {
        operational: 'All Operational',
        minor: 'Minor Degradation',
        major: 'Active Disruption',
        critical: 'Critical Outage',
      };
      this.headerHealthTag.textContent = labels[health] || 'Live Telemetry';
    }

    if (this.footerLastSync) {
      this.footerLastSync.textContent = `Synced ${formatRelativeTime(outageStore.lastSyncedAt)}`;
    }
  }

  #positionSwitcherThumb(animate = true) {
    let targetBtn = this.statusNavBtn;
    if (this.currentRoute === 'admin') targetBtn = this.adminNavBtn;
    else if (this.currentRoute === 'id-admin') targetBtn = this.idAdminNavBtn;
    if (!targetBtn || !this.switcherThumb) return;

    const trackRect = targetBtn.parentElement.getBoundingClientRect();
    const btnRect = targetBtn.getBoundingClientRect();
    const offsetX = btnRect.left - trackRect.left - 4;

    if (!animate) {
      this.switcherThumb.style.transition = 'none';
    }
    this.switcherThumb.style.width = `${btnRect.width}px`;
    this.switcherThumb.style.transform = `translateX(${offsetX}px)`;
    if (!animate) {
      requestAnimationFrame(() => {
        this.switcherThumb.style.transition = '';
      });
    }
  }

  navigate(route, { animate = true, updateHash = true, incidentId = null } = {}) {
    if (route === this.currentRoute) {
      if (incidentId) this.modals.openIncidentDetail(incidentId);
      return;
    }

    const prevIndex = ROUTE_ORDER[this.currentRoute] ?? 0;
    const nextIndex = ROUTE_ORDER[route] ?? 0;
    const direction = nextIndex >= prevIndex ? 'forward' : 'backward';
    this.currentRoute = route;

    if (updateHash) {
      const targetHash = `#/${route}`;
      if (window.location.hash !== targetHash) {
        history.pushState(null, '', targetHash);
      }
    }

    const titles = {
      status: 'StatusBoard — Live System Status & Outage Communications',
      admin: 'Admin Console — StatusBoard Outage Manager',
      'id-admin': 'ID Admin Console — StatusBoard Identity & Access',
    };
    document.title = titles[route] || titles.status;

    this.statusNavBtn.setAttribute('aria-selected', String(route === 'status'));
    this.adminNavBtn.setAttribute('aria-selected', String(route === 'admin'));
    this.idAdminNavBtn.setAttribute('aria-selected', String(route === 'id-admin'));

    if (route === 'status') {
      this.footerSwitchLink.innerHTML = 'Open Admin Console &rarr;';
    } else if (route === 'admin') {
      this.footerSwitchLink.innerHTML = 'Open ID Admin Console &rarr;';
    } else {
      this.footerSwitchLink.innerHTML = '&larr; View Customer Status Page';
    }

    requestAnimationFrame(() => this.#positionSwitcherThumb(animate));

    const mountRoute = () => {
      if (this.activeView?.destroy) {
        this.activeView.destroy();
      }
      this.mainEl.innerHTML = '';

      if (route === 'status') {
        this.activeView = new StatusPageView(this.mainEl, {
          onSelectIncident: (id) => this.modals.openIncidentDetail(id),
        });
      } else if (route === 'admin') {
        this.activeView = new AdminPageView(this.mainEl, {
          onAdd: () => this.modals.openEditor(null),
          onEdit: (id) => this.modals.openEditor(id),
          onCloseOutage: (id) => this.modals.openCloseOutage(id),
          onReopen: async (id) => {
            try {
              const res = await outageStore.reopenOutage(id);
              this.showToast(
                `Reopened ${id}${res.auditEntry?.sheetSynced ? ' · Logged to Google Sheet ✓' : ''}`
              );
              this.#refreshCurrentView(true);
            } catch (err) {
              this.showToast(err.message || 'Could not reopen outage');
            }
          },
          onDelete: (id) => this.modals.openDeleteOutage(id),
          onPreview: (id) => this.modals.openIncidentDetail(id),
          onStageChange: async (id, stage) => {
            try {
              const res = await outageStore.advanceStage(id, stage);
              this.showToast(
                `${id} moved to ${stage}${res.auditEntry?.sheetSynced ? ' · Logged to Sheet ✓' : ''}`
              );
              this.#refreshCurrentView(true);
            } catch (err) {
              this.showToast(err.message || 'Could not update stage');
            }
          },
          onResetDemo: async () => {
            try {
              const res = await outageStore.resetDemoData();
              this.showToast(
                `Restored sample outages${res.auditEntry?.sheetSynced ? ' · Logged to Sheet ✓' : ''}`
              );
              this.#refreshCurrentView(true);
            } catch (err) {
              this.showToast(err.message || 'Could not reset demo data');
            }
          },
          onGoIdAdmin: () => this.navigate('id-admin'),
          onConfigureSheetBridge: () => this.modals.openSheetBridge(),
          onToast: (msg) => this.showToast(msg),
        });
      } else {
        this.activeView = new IdAdminPageView(this.mainEl, {
          onAddAccount: (accountType) => this.modals.openIdAdminEditor(null, accountType),
          onEditAccount: (id, accountType) => this.modals.openIdAdminEditor(id, accountType),
          onToggleStatus: async (id, accountType, nextStatus) => {
            try {
              const res = await outageStore.updateAdminAccount(id, {
                accountType,
                status: nextStatus,
              });
              this.showToast(
                `${id} ${nextStatus === 'active' ? 'activated' : 'suspended'}${res.auditEntry?.sheetSynced ? ' · Logged to ID Admin Sheet ✓' : ''}`
              );
              this.#refreshCurrentView(true);
            } catch (err) {
              this.showToast(err.message || 'Could not update account status');
            }
          },
          onDeleteAccount: (id, accountType) => this.modals.openDeleteAdmin(id, accountType),
          onGoAdminConsole: () => this.navigate('admin'),
          onConfigureSheetBridge: () => this.modals.openSheetBridge(),
          onToast: (msg) => this.showToast(msg),
        });
      }

      this.activeView.mount();
      window.scrollTo({ top: 0, behavior: 'instant' });
    };

    if (animate) {
      startViewTransitionSafe(mountRoute, [direction]);
    } else {
      mountRoute();
    }

    if (incidentId) {
      setTimeout(() => this.modals.openIncidentDetail(incidentId), 150);
    }
  }

  #refreshCurrentView(useViewTransition = true) {
    this.#syncChromeIndicators();
    if (this.activeView?.refresh) {
      this.activeView.refresh(useViewTransition);
    }
  }

  showToast(message, { actionLabel, onAction, duration = 4500 } = {}) {
    const toast = document.createElement('div');
    toast.className = 'toast-item';
    toast.setAttribute('role', 'status');

    const text = document.createElement('span');
    text.textContent = message;
    toast.append(text);

    const dismiss = async () => {
      if (toast.dataset.dismissed) return;
      toast.dataset.dismissed = '1';
      if (canTransitionDisplay()) {
        toast.hidden = true;
      } else {
        toast.setAttribute('data-closing', '');
      }
      const anims = toast.getAnimations();
      if (anims.length > 0) {
        await Promise.race([
          Promise.allSettled(anims.map((a) => a.finished)),
          new Promise((r) => setTimeout(r, 500)),
        ]);
      }
      toast.remove();
    };

    if (actionLabel && onAction) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'toast-action-btn';
      btn.textContent = actionLabel;
      btn.addEventListener('click', () => {
        onAction();
        dismiss();
      });
      toast.append(btn);
    }

    this.toastRegion.append(toast);
    setTimeout(dismiss, duration);
  }
}

if (document.readyState === 'loading') {
  window.addEventListener('DOMContentLoaded', () => {
    new StatusBoardApp();
  });
} else {
  new StatusBoardApp();
}
