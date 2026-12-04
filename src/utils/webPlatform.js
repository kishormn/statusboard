/**
 * Modern Web Platform Utilities
 * Implements Modern Web Guidance patterns & fallbacks:
 * - View Transitions with directional types & graceful fallback
 * - Top-layer <dialog> exit transition probing & Safari/Firefox fallback
 * - <dialog closedby="any"> light-dismiss fallback
 * - Mobile bottom-sheet swipe-down-to-dismiss
 * - :user-invalid ARIA error synchronization & live announcer
 */

export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Progressive-enhancement View Transition wrapper supporting directional types.
 */
export function startViewTransitionSafe(updateFn, types = []) {
  if (typeof document.startViewTransition !== 'function') {
    updateFn();
    return null;
  }

  let transition;
  try {
    if (types.length > 0) {
      transition = document.startViewTransition({
        update: updateFn,
        types,
      });
    } else {
      transition = document.startViewTransition(updateFn);
    }
  } catch {
    transition = document.startViewTransition(updateFn);
  }

  transition?.ready?.catch(() => {});
  transition?.finished?.catch(() => {});
  return transition;
}

/* ==========================================================================
   Discrete Display & Top-Layer Exit Probing (Firefox / Safari Fallback)
   ========================================================================== */

let cachedDisplayTransitionSupport;

export function canTransitionDisplay() {
  if (cachedDisplayTransitionSupport !== undefined) return cachedDisplayTransitionSupport;
  if (!window.CSS?.supports?.('transition-behavior', 'allow-discrete') || !document.body) {
    return false;
  }
  const probe = document.createElement('div');
  probe.style.cssText = 'transition: display 1s allow-discrete !important; display: block;';
  document.body.appendChild(probe);
  getComputedStyle(probe).display;
  probe.style.display = 'none';
  cachedDisplayTransitionSupport = getComputedStyle(probe).display === 'block';
  probe.remove();
  return cachedDisplayTransitionSupport;
}

export function supportsTopLayerExit() {
  return Boolean(window.CSS?.supports?.('overlay', 'auto') && canTransitionDisplay());
}

/**
 * Smoothly closes a native <dialog>, animating exit in Chrome/Edge natively
 * and via [data-closing] + getAnimations() in Firefox/Safari.
 */
export async function closeTopLayerDialog(dialog, returnValue = '') {
  if (!dialog || !dialog.open) return;

  if (!supportsTopLayerExit()) {
    dialog.setAttribute('data-closing', '');
    const animations = dialog.getAnimations({ subtree: true });
    if (animations.length > 0) {
      await Promise.race([
        Promise.allSettled(animations.map((a) => a.finished)),
        new Promise((resolve) => setTimeout(resolve, 600)),
      ]);
    }
    if (!dialog.hasAttribute('data-closing')) return;
    dialog.removeAttribute('data-closing');
  }

  if (dialog.open) {
    dialog.close(returnValue);
  }
}

/**
 * Fallback for browsers without native <dialog closedby="any"> support (e.g., Safari).
 * Checks pointerdown AND pointerup outside dialog rect so text selection drags don't dismiss.
 */
export function setupDialogLightDismissFallback(dialog, onLightDismiss) {
  if ('closedBy' in HTMLDialogElement.prototype) return;

  const isOutside = (e) => {
    const r = dialog.getBoundingClientRect();
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  };

  let pressedOutside = false;
  dialog.addEventListener('pointerdown', (e) => {
    if (dialog.getAttribute('closedby') !== 'any') {
      pressedOutside = false;
      return;
    }
    pressedOutside = isOutside(e);
  });

  dialog.addEventListener('pointerup', (e) => {
    if (dialog.getAttribute('closedby') !== 'any') return;
    if (pressedOutside && isOutside(e)) {
      if (onLightDismiss) onLightDismiss();
      else closeTopLayerDialog(dialog);
    }
    pressedOutside = false;
  });
}

/**
 * Tactile mobile bottom-sheet drag-to-dismiss on the grab bar.
 */
export function setupSheetSwipeToDismiss(dialog, onRequestClose) {
  const handle = dialog.querySelector('.sheet-drag-bar');
  if (!handle) return;

  let startY = 0;
  let deltaY = 0;
  let dragging = false;

  handle.addEventListener('pointerdown', (e) => {
    if (!window.matchMedia('(max-width: 640px)').matches) return;
    dragging = true;
    startY = e.clientY;
    deltaY = 0;
    handle.setPointerCapture(e.pointerId);
    dialog.style.transition = 'none';
  });

  handle.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    deltaY = Math.max(0, e.clientY - startY);
    dialog.style.transform = `translateY(${deltaY}px)`;
  });

  const finishDrag = () => {
    if (!dragging) return;
    dragging = false;
    dialog.style.transition = '';
    dialog.style.transform = '';
    if (deltaY > 90) {
      onRequestClose();
    }
  };

  handle.addEventListener('pointerup', finishDrag);
  handle.addEventListener('pointercancel', finishDrag);
}

/* ==========================================================================
   Accessible Form Validation (:user-invalid ARIA Sync + Fallback)
   ========================================================================== */

let formAnnouncer;
let announceTimer;
let announcedField;

function getFormAnnouncer() {
  if (!formAnnouncer) {
    formAnnouncer = document.createElement('div');
    formAnnouncer.setAttribute('aria-live', 'polite');
    formAnnouncer.className = 'visually-hidden';
    document.body.append(formAnnouncer);
  }
  return formAnnouncer;
}

function linkFieldError(el, shown) {
  const errorId = el.dataset.error;
  if (!errorId) return;
  const ids = (el.getAttribute('aria-describedby') || '')
    .split(/\s+/)
    .filter((id) => id && id !== errorId);
  if (shown) ids.push(errorId);
  if (ids.length) el.setAttribute('aria-describedby', ids.join(' '));
  else el.removeAttribute('aria-describedby');
}

function spokenText(node) {
  const copy = node.cloneNode(true);
  copy.querySelectorAll('[aria-hidden="true"]').forEach((n) => n.remove());
  copy
    .querySelectorAll('[role="img"][aria-label]')
    .forEach((n) => n.replaceWith(`${n.getAttribute('aria-label')}: `));
  return copy.textContent.replace(/\s+/g, ' ').trim();
}

export function setupFormValidationA11y(form) {
  const supportsUserInvalid = CSS.supports('selector(:user-invalid)');
  const flagged = new WeakSet();
  const announced = new WeakSet();
  const dirtyState = new WeakMap();
  const announcer = getFormAnnouncer();

  const announceError = (el) => {
    const error = document.getElementById(el.dataset.error);
    if (!error) return;
    const label = el.labels?.[0] ? `${spokenText(el.labels[0])}: ` : '';
    clearTimeout(announceTimer);
    announcer.textContent = '';
    announcedField = el;
    announceTimer = setTimeout(() => {
      announcer.textContent = label + spokenText(error);
    }, 450);
  };

  const syncAria = (el, shouldAnnounce = false) => {
    if (!el.matches?.('input, select, textarea')) return;
    const isInvalid = supportsUserInvalid
      ? el.matches(':user-invalid')
      : el.classList.contains('user-invalid-fallback');

    if (isInvalid) {
      if (shouldAnnounce && !announced.has(el)) {
        announceError(el);
        announced.add(el);
      }
      el.setAttribute('aria-invalid', 'true');
      linkFieldError(el, true);
      flagged.add(el);
    } else if (flagged.has(el) || el.getAttribute('aria-invalid') !== 'true') {
      el.setAttribute('aria-invalid', 'false');
      linkFieldError(el, false);
      flagged.delete(el);
      announced.delete(el);
      if (announcedField === el) {
        clearTimeout(announceTimer);
        announcer.textContent = '';
      }
    }
  };

  const updateFallbackClasses = (el) => {
    const valid = el.validity.valid;
    el.classList.toggle('user-invalid-fallback', !valid);
    el.classList.toggle('user-valid-fallback', valid);
  };

  form.querySelectorAll('input, select, textarea').forEach((el) => syncAria(el));

  form.addEventListener(
    'blur',
    (e) => {
      const el = e.target;
      if (!supportsUserInvalid && el.checkValidity) {
        const st = dirtyState.get(el) || { interacted: false, blurred: false };
        st.blurred = true;
        dirtyState.set(el, st);
        if (st.interacted) updateFallbackClasses(el);
      }
      syncAria(el, true);
    },
    true
  );

  form.addEventListener('input', (e) => {
    const el = e.target;
    if (!supportsUserInvalid && el.checkValidity) {
      const st = dirtyState.get(el) || { interacted: false, blurred: false };
      st.interacted = true;
      dirtyState.set(el, st);
      if (st.blurred) updateFallbackClasses(el);
    }
    if (el.hasAttribute('aria-invalid')) syncAria(el);
  });

  form.addEventListener(
    'invalid',
    (e) => {
      const el = e.target;
      if (!supportsUserInvalid && el.checkValidity) {
        dirtyState.set(el, { interacted: true, blurred: true });
        updateFallbackClasses(el);
      }
      announced.add(el);
      syncAria(el);
    },
    true
  );

  form.addEventListener(
    'reset',
    () => {
      setTimeout(() => {
        [...form.elements].forEach((el) => {
          dirtyState.delete(el);
          el.classList.remove('user-invalid-fallback', 'user-valid-fallback');
          syncAria(el);
        });
      });
    },
    true
  );

  return {
    resetValidation() {
      [...form.elements].forEach((el) => {
        dirtyState.delete(el);
        el.classList.remove('user-invalid-fallback', 'user-valid-fallback');
        flagged.delete(el);
        announced.delete(el);
        if (el.matches?.('input, select, textarea')) {
          el.setAttribute('aria-invalid', 'false');
          linkFieldError(el, false);
        }
      });
    },
    validateAll() {
      let firstInvalid = null;
      [...form.elements].forEach((el) => {
        if (!el.matches?.('input, select, textarea') || el.disabled) return;
        if (!el.validity.valid) {
          if (!firstInvalid) firstInvalid = el;
          if (!supportsUserInvalid) {
            dirtyState.set(el, { interacted: true, blurred: true });
            updateFallbackClasses(el);
          } else {
            // Trigger native :user-invalid on submit attempt
            el.checkValidity();
          }
          el.classList.add('user-invalid-fallback');
          syncAria(el);
        }
      });
      if (firstInvalid) firstInvalid.focus();
      return !firstInvalid;
    },
  };
}

/* ==========================================================================
   Time & Duration Formatters + Animated Telemetry Counter
   ========================================================================== */

export function formatDuration(startIso, endIso = null) {
  const startMs = new Date(startIso).getTime();
  const endMs = endIso ? new Date(endIso).getTime() : Date.now();
  const diffMin = Math.max(1, Math.floor((endMs - startMs) / 60000));

  if (diffMin < 60) return `${diffMin}m`;
  const hours = Math.floor(diffMin / 60);
  const mins = diffMin % 60;
  if (hours < 24) return mins ? `${hours}h ${mins}m` : `${hours}h`;
  const days = Math.floor(hours / 24);
  const remH = hours % 24;
  return remH ? `${days}d ${remH}h` : `${days}d`;
}

export function formatRelativeTime(iso) {
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (diffSec < 45) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  return `${diffDay}d ago`;
}

export function formatClockTime(iso) {
  const date = new Date(iso);
  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(date);
}

/**
 * Smooth rolling integer counter (respects prefers-reduced-motion).
 */
export function animateCountUp(el, targetValue, suffix = '') {
  if (!el) return;
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const from = Number(el.dataset.currentVal ?? 0);
  const to = Number(targetValue);
  el.dataset.currentVal = String(to);

  if (reduced || from === to || Number.isNaN(from) || Number.isNaN(to)) {
    el.textContent = `${to}${suffix}`;
    return;
  }

  const start = performance.now();
  const duration = 340;
  const tick = (now) => {
    const p = Math.min(1, (now - start) / duration);
    const eased = 1 - Math.pow(1 - p, 3);
    const val = Math.round(from + (to - from) * eased);
    el.textContent = `${val}${suffix}`;
    if (p < 1) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}
