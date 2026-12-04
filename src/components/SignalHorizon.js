/**
 * Kinetic Signal Horizon — Interactive Live Seismograph Canvas
 *
 * Visually reflects real-time system health:
 * - operational: calm emerald harmonic wave
 * - minor: warm amber ripple with subtle modulation
 * - major: signal vermilion active telemetry waves
 * - critical: high-energy crimson seismic oscillation
 *
 * Features:
 * - Interactive pointer/touch scrubbing across timeline checkpoints
 * - Accessible Pause / Resume button (WCAG 2.2.2 Pause, Stop, Hide)
 * - Automatic calm static curve under prefers-reduced-motion: reduce
 */

const HEALTH_PROFILES = {
  operational: {
    colorVar: '--sig-operational',
    amp: 0.14,
    speed: 0.022,
    harmonics: 1,
    turbulence: 0.04,
    label: 'Nominal heartbeat · 99.98% 24h',
  },
  minor: {
    colorVar: '--sig-minor',
    amp: 0.28,
    speed: 0.036,
    harmonics: 2,
    turbulence: 0.14,
    label: 'Minor signal ripple · Partial degradation',
  },
  major: {
    colorVar: '--sig-major',
    amp: 0.44,
    speed: 0.052,
    harmonics: 3,
    turbulence: 0.24,
    label: 'Elevated disruption · Active incident telemetry',
  },
  critical: {
    colorVar: '--sig-critical',
    amp: 0.62,
    speed: 0.068,
    harmonics: 4,
    turbulence: 0.36,
    label: 'Critical anomaly · High-priority outage response',
  },
};

export class SignalHorizonController {
  constructor(canvas, readoutEl, pauseBtnEl) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.readoutEl = readoutEl;
    this.pauseBtnEl = pauseBtnEl;

    this.health = 'operational';
    this.phase = 0;
    this.rafId = null;
    this.pointerX = null;
    this.hoverEnergy = 0;
    this.reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.paused = this.reducedMotion;

    this.#bindEvents();
    this.#resize();
    this.#syncPauseButton();
    this.renderOnce();
    if (!this.paused) this.#loop();
  }

  setHealth(health) {
    this.health = HEALTH_PROFILES[health] ? health : 'operational';
    if (this.readoutEl && this.pointerX === null) {
      this.readoutEl.textContent = HEALTH_PROFILES[this.health].label;
    }
    if (this.paused) this.renderOnce();
  }

  #bindEvents() {
    this._onResize = () => {
      this.#resize();
      this.renderOnce();
    };
    window.addEventListener('resize', this._onResize);

    this._onPointerMove = (e) => {
      const rect = this.canvas.getBoundingClientRect();
      const x = Math.max(0, Math.min(rect.width, e.clientX - rect.left));
      this.pointerX = x / rect.width;
      this.hoverEnergy = 1;

      const minsAgo = Math.round((1 - this.pointerX) * 60);
      if (this.readoutEl) {
        this.readoutEl.textContent =
          minsAgo <= 1
            ? 'Probe: Live now · Signal streaming'
            : `Probe: ${minsAgo}m ago · ${this.health.toUpperCase()} state`;
      }
      if (this.paused) this.renderOnce();
    };

    this._onPointerLeave = () => {
      this.pointerX = null;
      if (this.readoutEl) {
        this.readoutEl.textContent = HEALTH_PROFILES[this.health].label;
      }
      if (this.paused) this.renderOnce();
    };

    this.canvas.addEventListener('pointermove', this._onPointerMove);
    this.canvas.addEventListener('pointerleave', this._onPointerLeave);

    if (this.pauseBtnEl) {
      this._onTogglePause = () => {
        this.paused = !this.paused;
        document.documentElement.dataset.signalPaused = String(this.paused);
        this.#syncPauseButton();
        if (this.paused) {
          cancelAnimationFrame(this.rafId);
          this.renderOnce();
        } else {
          this.#loop();
        }
      };
      this.pauseBtnEl.addEventListener('click', this._onTogglePause);
    }
  }

  #syncPauseButton() {
    if (!this.pauseBtnEl) return;
    // Notice: label changes between Pause and Play — do NOT also set aria-pressed (WCAG 2.2.2)
    this.pauseBtnEl.innerHTML = this.paused
      ? `<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M4.5 3L12.5 8L4.5 13V3Z"/></svg><span>Resume wave</span>`
      : `<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><rect x="3.5" y="3" width="3" height="10" rx="1"/><rect x="9.5" y="3" width="3" height="10" rx="1"/></svg><span>Pause wave</span>`;
  }

  #resize() {
    const rect = this.canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.width = Math.max(240, rect.width);
    this.height = Math.max(88, rect.height);
    this.canvas.width = Math.round(this.width * dpr);
    this.canvas.height = Math.round(this.height * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  #computeY(t, phase, profile, centerY, maxAmp) {
    // Taper gently at horizontal edges
    const edgeEnvelope = Math.sin(t * Math.PI);
    let signal = Math.sin(t * Math.PI * 3.4 - phase) * 0.52;

    if (profile.harmonics >= 2) {
      signal += Math.sin(t * Math.PI * 7.5 - phase * 1.45) * profile.turbulence;
    }
    if (profile.harmonics >= 3) {
      // Smooth continuous telemetry heartbeat pulse (no modulo discontinuity)
      const wrapped = (((t * 2.2 - phase * 0.14) % 1) + 1) % 1;
      const dist = wrapped - 0.5;
      const spike = Math.exp(-Math.pow(dist * 13, 2)) * Math.cos(dist * 14) * 0.82;
      signal += spike * (profile.harmonics === 4 ? 1.15 : 0.8);
    }

    // Subtle interactive pointer ripple
    if (this.pointerX !== null && this.hoverEnergy > 0.01) {
      const dx = t - this.pointerX;
      const pointerWave = Math.exp(-dx * dx * 95) * Math.cos(dx * 42) * 0.38 * this.hoverEnergy;
      signal += pointerWave;
    }

    return centerY - signal * maxAmp * (0.28 + 0.72 * edgeEnvelope);
  }

  renderOnce() {
    const ctx = this.ctx;
    const w = this.width;
    const h = this.height;
    if (!w || !h) return;

    const styles = getComputedStyle(document.documentElement);
    const profile = HEALTH_PROFILES[this.health];
    const strokeColor = styles.getPropertyValue(profile.colorVar).trim() || '#2a9d6e';
    const hairlineColor = styles.getPropertyValue('--border-hairline').trim() || '#ddd';

    ctx.clearRect(0, 0, w, h);

    const centerY = h * 0.52;
    const maxAmp = h * 0.38 * (0.55 + profile.amp);

    // Subtle baseline calibration rule
    ctx.save();
    ctx.strokeStyle = hairlineColor;
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 6]);
    ctx.beginPath();
    ctx.moveTo(0, centerY);
    ctx.lineTo(w, centerY);
    ctx.stroke();
    ctx.restore();

    // Secondary echo trace (depth without clutter)
    ctx.save();
    ctx.beginPath();
    const steps = Math.min(180, Math.max(80, Math.floor(w / 5)));
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const x = t * w;
      const y = this.#computeY(t, this.phase - 0.55, profile, centerY + 3, maxAmp * 0.58);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = strokeColor;
    ctx.globalAlpha = 0.24;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.restore();

    // Primary precision waveform trace
    ctx.save();
    ctx.beginPath();
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const x = t * w;
      const y = this.#computeY(t, this.phase, profile, centerY, maxAmp);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = strokeColor;
    ctx.lineWidth = 2.4;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.stroke();

    // Soft area fill beneath curve
    ctx.lineTo(w, h);
    ctx.lineTo(0, h);
    ctx.closePath();
    const grad = ctx.createLinearGradient(0, centerY - maxAmp, 0, h);
    grad.addColorStop(0, strokeColor);
    grad.addColorStop(1, 'transparent');
    ctx.globalAlpha = 0.11;
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.restore();

    // Interactive probe crosshair & node when user hovers/scrubs
    if (this.pointerX !== null) {
      const px = this.pointerX * w;
      const py = this.#computeY(this.pointerX, this.phase, profile, centerY, maxAmp);
      ctx.save();
      ctx.strokeStyle = strokeColor;
      ctx.globalAlpha = 0.4;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(px, 8);
      ctx.lineTo(px, h - 8);
      ctx.stroke();

      ctx.globalAlpha = 1;
      ctx.fillStyle = strokeColor;
      ctx.beginPath();
      ctx.arc(px, py, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  #loop = () => {
    if (this.paused) return;
    const profile = HEALTH_PROFILES[this.health];
    this.phase += profile.speed;
    if (this.pointerX === null && this.hoverEnergy > 0) {
      this.hoverEnergy = Math.max(0, this.hoverEnergy - 0.04);
    }
    this.renderOnce();
    this.rafId = requestAnimationFrame(this.#loop);
  };

  destroy() {
    cancelAnimationFrame(this.rafId);
    window.removeEventListener('resize', this._onResize);
    this.canvas.removeEventListener('pointermove', this._onPointerMove);
    this.canvas.removeEventListener('pointerleave', this._onPointerLeave);
    if (this.pauseBtnEl && this._onTogglePause) {
      this.pauseBtnEl.removeEventListener('click', this._onTogglePause);
    }
  }
}
