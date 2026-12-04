import { outageStore, STAGES } from '../store/outageStore.js';
import {
  escapeHtml,
  formatDuration,
  formatRelativeTime,
  startViewTransitionSafe,
} from '../utils/webPlatform.js';
import { SignalHorizonController } from '../components/SignalHorizon.js';

const HEALTH_COPY = {
  operational: {
    kicker: 'ALL SYSTEMS NOMINAL',
    title: 'All systems are operational',
    subtitle:
      'Every customer-facing platform service is healthy with zero active outages reported.',
  },
  minor: {
    kicker: 'MINOR SERVICE DEGRADATION',
    title: 'Partial performance degradation',
    subtitle:
      'One or more services are experiencing minor delays. Select any active outage below to read the latest engineering status.',
  },
  major: {
    kicker: 'ACTIVE SERVICE DISRUPTION',
    title: 'Active outages in progress',
    subtitle:
      'Our team is actively mitigating prevailing disruptions. Click any outage card to inspect live admin updates and timeline history.',
  },
  critical: {
    kicker: 'CRITICAL INCIDENT RESPONSE',
    title: 'Major system outage underway',
    subtitle:
      'High-priority incident response is underway. Click an outage below for real-time mitigation status from our incident commanders.',
  },
};

export function renderIncidentFolioCard(incident, index = 0) {
  const stageIdx = Math.max(0, STAGES.indexOf(incident.stage));
  const filledCount = incident.status === 'resolved' ? 4 : Math.min(3, stageIdx + 1);
  const durationLabel =
    incident.status === 'resolved'
      ? `Resolved in ${formatDuration(incident.createdAt, incident.resolvedAt)}`
      : `Ongoing · ${formatDuration(incident.createdAt)}`;

  const railSegments = [0, 1, 2, 3]
    .map((i) => `<span class="rail-seg ${i < filledCount ? 'is-filled' : ''}"></span>`)
    .join('');

  const servicesHtml = incident.services
    .map((svc) => `<span class="service-tag">${escapeHtml(svc)}</span>`)
    .join('');

  const sevLabel = incident.status === 'resolved' ? 'Resolved' : incident.severity;
  const sevAttr = incident.status === 'resolved' ? 'resolved' : incident.severity;

  return `
    <button
      type="button"
      class="incident-folio stagger-in"
      style="view-transition-name: card-${escapeHtml(incident.id)}; --stagger-index: ${index};"
      data-incident-id="${escapeHtml(incident.id)}"
      data-severity="${escapeHtml(incident.severity)}"
      data-state="${escapeHtml(incident.status)}"
      aria-label="Inspect outage ${escapeHtml(incident.title)}, severity ${escapeHtml(sevLabel)}, stage ${escapeHtml(incident.stage)}"
    >
      <span class="folio-bar" aria-hidden="true"></span>
      <span class="folio-body">
        <span class="folio-meta-row">
          <span class="folio-badges">
            <span class="mono-code">${escapeHtml(incident.id)}</span>
            <span class="severity-tag" data-severity="${escapeHtml(sevAttr)}">${escapeHtml(sevLabel)}</span>
            <span class="stage-pill">${escapeHtml(capitalize(incident.stage))}</span>
          </span>
          <span class="folio-duration">${escapeHtml(durationLabel)} · Updated ${escapeHtml(formatRelativeTime(incident.updatedAt))}</span>
        </span>

        <span class="folio-title-row">
          <span class="folio-title">${escapeHtml(incident.title)}</span>
          <span class="folio-arrow" aria-hidden="true">
            <svg viewBox="0 0 16 16" fill="none">
              <path d="M3.5 8H12.5M12.5 8L8.5 4M12.5 8L8.5 12" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>
            </svg>
          </span>
        </span>

        <span class="folio-excerpt">${escapeHtml(incident.statusMessage)}</span>

        <span class="folio-footer-row">
          <span class="service-tag-list">${servicesHtml}</span>
          <span class="stage-rail" aria-hidden="true">
            ${railSegments}
            <span class="rail-caption">Click for status</span>
          </span>
        </span>
      </span>
    </button>
  `;
}

function capitalize(str) {
  return str ? str.charAt(0).toUpperCase() + str.slice(1) : '';
}

export class StatusPageView {
  constructor(container, { onSelectIncident }) {
    this.container = container;
    this.onSelectIncident = onSelectIncident;
    this.selectedService = null;
    this.resolvedOpen = false;
    this.horizonController = null;
    this.abortController = new AbortController();
  }

  mount() {
    this.render(false);
  }

  refresh(useViewTransition = true) {
    if (useViewTransition) {
      startViewTransitionSafe(() => this.#patchDynamicRegions());
    } else {
      this.#patchDynamicRegions();
    }
  }

  render(preserveWave = false) {
    const health = outageStore.getOverallHealth();
    const copy = HEALTH_COPY[health];
    const active = outageStore.getActive();
    const resolved = outageStore.getResolved();
    const serviceList = outageStore.getServiceHealthMap();
    const healthyCount = serviceList.filter((s) => s.status === 'operational').length;

    if (!preserveWave && this.horizonController) {
      this.horizonController.destroy();
      this.horizonController = null;
    }

    this.container.innerHTML = `
      <section class="signal-horizon" id="signal-horizon" data-health="${escapeHtml(health)}" aria-labelledby="status-hero-title">
        <div class="horizon-top">
          <div class="horizon-copy">
            <div class="horizon-kicker">
              <span class="signal-beacon" aria-hidden="true"></span>
              <span id="horizon-kicker-text">${escapeHtml(copy.kicker)}</span>
            </div>
            <h1 class="horizon-title" id="status-hero-title">${escapeHtml(copy.title)}</h1>
            <p class="horizon-subtitle" id="horizon-subtitle">${escapeHtml(copy.subtitle)}</p>
          </div>

          <div class="horizon-telemetry">
            <div class="telemetry-stat">
              <span class="telemetry-label">Active Outages</span>
              <span class="telemetry-value" id="stat-active-outages">${active.length}</span>
            </div>
            <div class="telemetry-stat">
              <span class="telemetry-label">Healthy Systems</span>
              <span class="telemetry-value" id="stat-healthy-systems">${healthyCount}/${serviceList.length}</span>
            </div>
          </div>
        </div>

        <div class="signal-wave-stage">
          <canvas
            id="signal-horizon-canvas"
            class="signal-canvas"
            aria-label="Live interactive system health waveform"
            role="img"
          ></canvas>
          <div class="wave-probe-readout" id="wave-probe-readout">
            Move pointer or tap along wave to inspect telemetry
          </div>
          <div class="wave-controls">
            <button type="button" class="pause-signal-btn" id="pause-signal-btn">
              Pause wave
            </button>
          </div>
        </div>
      </section>

      <section class="service-ribbon-section" aria-labelledby="services-heading">
        <div class="section-header">
          <h2 class="section-title" id="services-heading">System Components</h2>
          <span class="section-meta" id="service-filter-meta">Tap any system to filter outages</span>
        </div>
        <div
          class="service-scroller"
          id="service-scroller"
          role="region"
          aria-label="System components status ribbon"
        ></div>
      </section>

      <section aria-labelledby="active-outages-heading">
        <div class="section-header">
          <h2 class="section-title" id="active-outages-heading">Active Outages</h2>
          <span class="section-meta" id="active-feed-meta"></span>
        </div>
        <div class="outages-feed" id="customer-active-feed"></div>
      </section>

      <section class="resolved-disclosure" id="resolved-section" aria-labelledby="resolved-heading">
        <button
          type="button"
          class="disclosure-trigger"
          id="resolved-toggle-btn"
          aria-expanded="${this.resolvedOpen}"
          aria-controls="resolved-panel"
        >
          <span id="resolved-heading">Recently Resolved Outages (${resolved.length})</span>
          <svg class="disclosure-chevron" viewBox="0 0 20 20" fill="none" aria-hidden="true">
            <path d="M5 7.5L10 12.5L15 7.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
          </svg>
        </button>
        <div class="resolved-panel ${this.resolvedOpen ? 'is-open' : ''}" id="resolved-panel" ${this.resolvedOpen ? '' : 'hidden'}>
          <div class="resolved-list-inner" id="customer-resolved-feed"></div>
        </div>
      </section>
    `;

    const canvas = this.container.querySelector('#signal-horizon-canvas');
    const readout = this.container.querySelector('#wave-probe-readout');
    const pauseBtn = this.container.querySelector('#pause-signal-btn');
    this.horizonController = new SignalHorizonController(canvas, readout, pauseBtn);
    this.horizonController.setHealth(health);

    this.#bindStaticListeners();
    this.#patchDynamicRegions();
  }

  #bindStaticListeners() {
    const { signal } = this.abortController;
    this.container.addEventListener(
      'click',
      (e) => {
        const card = e.target.closest('.incident-folio');
        if (card) {
          this.onSelectIncident(card.dataset.incidentId);
          return;
        }

        const chip = e.target.closest('.service-chip');
        if (chip) {
          const svc = chip.dataset.service || null;
          this.selectedService = this.selectedService === svc ? null : svc;
          startViewTransitionSafe(() => this.#patchDynamicRegions());
          return;
        }

        const toggleBtn = e.target.closest('#resolved-toggle-btn');
        if (toggleBtn) {
          this.#toggleResolvedPanel();
        }
      },
      { signal }
    );
  }

  #toggleResolvedPanel() {
    const panel = this.container.querySelector('#resolved-panel');
    const btn = this.container.querySelector('#resolved-toggle-btn');
    if (!panel || !btn) return;

    this.resolvedOpen = !this.resolvedOpen;
    btn.setAttribute('aria-expanded', String(this.resolvedOpen));

    if (this.resolvedOpen) {
      panel.hidden = false;
      requestAnimationFrame(() => panel.classList.add('is-open'));
    } else {
      panel.classList.remove('is-open');
      const transitions = panel.getAnimations().filter((a) => a instanceof CSSTransition);
      if (transitions.length === 0) {
        panel.hidden = true;
      } else {
        Promise.allSettled(transitions.map((t) => t.finished)).then(() => {
          if (!this.resolvedOpen) panel.hidden = true;
        });
      }
    }
  }

  #patchDynamicRegions() {
    const health = outageStore.getOverallHealth();
    const copy = HEALTH_COPY[health];
    const activeAll = outageStore.getActive();
    const resolvedAll = outageStore.getResolved();
    const serviceList = outageStore.getServiceHealthMap();
    const healthyCount = serviceList.filter((s) => s.status === 'operational').length;

    const horizon = this.container.querySelector('#signal-horizon');
    if (horizon) horizon.dataset.health = health;

    const kickerEl = this.container.querySelector('#horizon-kicker-text');
    const titleEl = this.container.querySelector('#status-hero-title');
    const subEl = this.container.querySelector('#horizon-subtitle');
    const activeStat = this.container.querySelector('#stat-active-outages');
    const healthyStat = this.container.querySelector('#stat-healthy-systems');

    if (kickerEl) kickerEl.textContent = copy.kicker;
    if (titleEl) titleEl.textContent = copy.title;
    if (subEl) subEl.textContent = copy.subtitle;
    if (activeStat) activeStat.textContent = String(activeAll.length);
    if (healthyStat) healthyStat.textContent = `${healthyCount}/${serviceList.length}`;
    if (this.horizonController) this.horizonController.setHealth(health);

    // Service Ribbon
    const scroller = this.container.querySelector('#service-scroller');
    if (scroller) {
      scroller.innerHTML = serviceList
        .map((svc) => {
          const isSelected = this.selectedService === svc.name;
          const statusLabel = svc.status === 'operational' ? 'OK' : svc.status;
          return `
            <button
              type="button"
              class="service-chip"
              data-service="${escapeHtml(svc.name)}"
              data-status="${escapeHtml(svc.status)}"
              aria-pressed="${isSelected}"
            >
              <span class="service-dot" aria-hidden="true"></span>
              <span>${escapeHtml(svc.name)}</span>
              <span class="service-chip-state">${escapeHtml(statusLabel)}</span>
            </button>
          `;
        })
        .join('');
    }

    const filterMeta = this.container.querySelector('#service-filter-meta');
    if (filterMeta) {
      filterMeta.textContent = this.selectedService
        ? `Filtering by ${this.selectedService} · Tap again to clear`
        : 'Tap any system to filter outages';
    }

    // Active Feed
    const filteredActive = this.selectedService
      ? activeAll.filter((o) => o.services.includes(this.selectedService))
      : activeAll;

    const activeFeed = this.container.querySelector('#customer-active-feed');
    const feedMeta = this.container.querySelector('#active-feed-meta');
    if (feedMeta) {
      feedMeta.textContent =
        filteredActive.length === 1
          ? '1 active outage · Click to view admin status'
          : `${filteredActive.length} active outages · Click any card for live status`;
    }

    if (activeFeed) {
      if (filteredActive.length === 0) {
        activeFeed.innerHTML = `
          <div class="all-clear-card">
            <div class="radar-emblem" aria-hidden="true">
              <span class="radar-ring"></span>
              <span class="radar-ring ring-2"></span>
              <span class="radar-core">
                <svg viewBox="0 0 24 24" fill="none">
                  <path d="M5 13L9.5 17.5L19 7.5" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
                </svg>
              </span>
            </div>
            <h2>${this.selectedService ? `No active outages on ${escapeHtml(this.selectedService)}` : 'Zero active outages right now'}</h2>
            <p>
              ${
                this.selectedService
                  ? 'This component is currently reporting normal operational telemetry.'
                  : 'All monitored services are running smoothly. If an outage occurs, live updates from our team will appear here immediately.'
              }
            </p>
            ${
              this.selectedService
                ? `<button type="button" class="btn btn-subtle btn-sm" id="clear-service-filter-btn">Show all systems</button>`
                : ''
            }
          </div>
        `;
        const clearBtn = activeFeed.querySelector('#clear-service-filter-btn');
        if (clearBtn) {
          clearBtn.addEventListener('click', () => {
            this.selectedService = null;
            startViewTransitionSafe(() => this.#patchDynamicRegions());
          });
        }
      } else {
        activeFeed.innerHTML = filteredActive
          .map((incident, i) => renderIncidentFolioCard(incident, i))
          .join('');
      }
    }

    // Resolved Archive
    const resolvedHeading = this.container.querySelector('#resolved-heading');
    if (resolvedHeading) {
      resolvedHeading.textContent = `Recently Resolved Outages (${resolvedAll.length})`;
    }

    const resolvedFeed = this.container.querySelector('#customer-resolved-feed');
    if (resolvedFeed) {
      if (resolvedAll.length === 0) {
        resolvedFeed.innerHTML = `<p class="dialog-lead">No resolved outages recorded yet.</p>`;
      } else {
        resolvedFeed.innerHTML = resolvedAll
          .map((incident, i) => renderIncidentFolioCard(incident, i))
          .join('');
      }
    }
  }

  destroy() {
    this.abortController.abort();
    if (this.horizonController) {
      this.horizonController.destroy();
      this.horizonController = null;
    }
  }
}
