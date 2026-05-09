// ─────────────────────────────────────────────
//  Maps Itinerary Planner — content.js
//  Runs on Google Maps pages.
//  Watches for place info panels → injects a
//  "Pin this place" button → saves to storage.
// ─────────────────────────────────────────────

(function () {
  'use strict';

  // ── Constants ──────────────────────────────
  const PIN_BUTTON_ID   = 'mip-pin-btn';
  const TOAST_ID        = 'mip-toast';
  const MAX_PINS        = 20;

  // ── State ──────────────────────────────────
  let lastObservedPanel = null;
  let toastTimer        = null;

  // ── 1. MutationObserver ────────────────────
  // Google Maps builds its UI dynamically, so we
  // watch the whole document for the place panel
  // sidebar appearing / changing.

  const observer = new MutationObserver(() => {
    tryInjectButton();
  });

  observer.observe(document.body, {
    childList: true,
    subtree:   true,
  });

  // Also try immediately in case the panel is
  // already visible when the script loads.
  tryInjectButton();

  // ── 2. Find place panel & inject button ───

  function tryInjectButton() {
    // The place name lives in an <h1> inside the
    // main sidebar role="main" element.
    const panel = document.querySelector('[role="main"]');
    if (!panel) return;

    const h1 = panel.querySelector('h1');
    if (!h1 || !h1.textContent.trim()) return;

    // Don't re-inject if nothing changed.
    if (panel === lastObservedPanel && document.getElementById(PIN_BUTTON_ID)) return;
    lastObservedPanel = panel;

    // Remove any stale button first.
    removeExistingButton();

    // Build and insert the button.
    const btn = buildPinButton(h1.textContent.trim());

    // Insert right after the h1 so it feels native.
    h1.parentElement.insertBefore(btn, h1.nextSibling);
  }

  // ── 3. Build the Pin button ────────────────

  function buildPinButton(placeName) {
    const btn = document.createElement('button');
    btn.id          = PIN_BUTTON_ID;
    btn.className   = 'mip-pin-btn';
    btn.textContent = '📍 Pin this place';
    btn.title       = `Save "${placeName}" to your itinerary`;

    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      handlePin(placeName, btn);
    });

    return btn;
  }

  function removeExistingButton() {
    const old = document.getElementById(PIN_BUTTON_ID);
    if (old) old.remove();
  }

  // ── 4. Handle pin action ───────────────────

  function handlePin(placeName, btn) {
    const coords = extractCoordinates();

    const location = {
      id:        Date.now(),
      name:      placeName,
      lat:       coords?.lat ?? null,
      lng:       coords?.lng ?? null,
      pinnedAt:  new Date().toISOString(),
    };

    savePinnedLocation(location, btn);
  }

  // ── 5. Extract coordinates from URL ───────
  // Google Maps encodes position as /@lat,lng,zoom
  // e.g. https://www.google.com/maps/place/Eiffel+Tower/@48.8583701,2.2922926,17z

  function extractCoordinates() {
    const match = window.location.href.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/);
    if (!match) return null;
    return {
      lat: parseFloat(match[1]),
      lng: parseFloat(match[2]),
    };
  }

  // ── 6. Save to Chrome storage ──────────────

  function savePinnedLocation(location, btn) {
    chrome.storage.local.get({ pinnedLocations: [] }, (result) => {
      const pins = result.pinnedLocations;

      // Prevent duplicates by name (case-insensitive).
      const isDuplicate = pins.some(
        (p) => p.name.toLowerCase() === location.name.toLowerCase()
      );

      if (isDuplicate) {
        showToast(`"${location.name}" is already pinned!`, 'warning');
        return;
      }

      // Enforce max pin limit.
      if (pins.length >= MAX_PINS) {
        showToast(`Max ${MAX_PINS} pins reached. Remove some first.`, 'error');
        return;
      }

      pins.push(location);

      chrome.storage.local.set({ pinnedLocations: pins }, () => {
        markButtonAsPinned(btn, location.name);
        showToast(`📍 "${location.name}" pinned!`, 'success');
      });
    });
  }

  // ── 7. Visual feedback ─────────────────────

  function markButtonAsPinned(btn, name) {
    btn.textContent    = '✅ Pinned!';
    btn.disabled       = true;
    btn.classList.add('mip-pin-btn--pinned');
  }

  function showToast(message, type = 'success') {
    // Remove existing toast.
    const existing = document.getElementById(TOAST_ID);
    if (existing) existing.remove();
    clearTimeout(toastTimer);

    const toast = document.createElement('div');
    toast.id          = TOAST_ID;
    toast.className   = `mip-toast mip-toast--${type}`;
    toast.textContent = message;
    document.body.appendChild(toast);

    // Animate in.
    requestAnimationFrame(() => toast.classList.add('mip-toast--visible'));

    // Auto-dismiss after 3 s.
    toastTimer = setTimeout(() => {
      toast.classList.remove('mip-toast--visible');
      setTimeout(() => toast.remove(), 300);
    }, 3000);
  }

})();
