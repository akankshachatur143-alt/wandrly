// ─────────────────────────────────────────────
//  Wandrly — popup.js
//  Wired to frosted-glass UI.
//  States: empty → pinned → itinerary → output
//  AI: Groq (llama-3.3-70b-versatile) — free tier
// ─────────────────────────────────────────────
'use strict';

const DOT_COLORS = [
  'var(--g-red)',
  'var(--g-blue)',
  'var(--g-green)',
  'var(--g-yellow)',
];

let days      = 3;
let tripStyle = 'Balanced';
let pins      = [];

const body         = document.body;
const countBinds   = document.querySelectorAll('[data-bind="count"]');
const placesList   = document.querySelector('[data-bind="places"]');
const daysBinds    = document.querySelectorAll('[data-bind="days"]');
const placeCount   = document.querySelector('[data-bind="placeCount"]');

document.addEventListener('DOMContentLoaded', () => {
  loadPins();
  bindActions();
  bindSegButtons();
});

// ── 1. Load pins ───────────────────────────
function loadPins() {
  chrome.storage.local.get({ pinnedLocations: [] }, ({ pinnedLocations }) => {
    pins = pinnedLocations;
    render();
  });
}

// ── 2. Render ──────────────────────────────
function render() {
  countBinds.forEach(el => el.textContent = pins.length);
  if (placeCount) placeCount.textContent = pins.length;
  daysBinds.forEach(el => el.textContent = days);
  renderPinsList();

  if (pins.length === 0) {
    setState('empty');
  } else if (!body.classList.contains('state-itinerary')) {
    setState('pinned');
  }
}

function setState(state) {
  body.className = `state-${state}`;
}

// ── 3. Render pins list ────────────────────
function renderPinsList() {
  if (!placesList) return;
  placesList.innerHTML = '';
  pins.forEach((pin, i) => {
    const color = DOT_COLORS[i % DOT_COLORS.length];
    const li = document.createElement('li');
    li.className = 'place';
    li.innerHTML = `
      <span class="place-dot" style="--dot:${color}"></span>
      <span class="place-text">
        <span class="place-name">${escapeHtml(pin.name)}</span>
        ${pin.lat ? `<span class="place-region">${pin.lat.toFixed(3)}, ${pin.lng.toFixed(3)}</span>` : ''}
      </span>
      <button class="place-remove" data-id="${pin.id}" aria-label="Remove">
        <svg viewBox="0 0 14 14" width="12" height="12" aria-hidden="true">
          <path d="M3 3l8 8M11 3l-8 8" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>
        </svg>
      </button>
    `;
    placesList.appendChild(li);
  });
}

// ── 4. Bind actions ────────────────────────
function bindActions() {
  document.addEventListener('click', (e) => {
    const removeBtn = e.target.closest('[data-id]');
    if (removeBtn) { e.preventDefault(); removePin(Number(removeBtn.dataset.id)); return; }

    const action = e.target.closest('[data-action]')?.dataset.action;
    if (!action) return;

    switch (action) {
      case 'back':
        e.preventDefault();
        setState(pins.length > 0 ? 'pinned' : 'empty');
        break;
      case 'days-dec':
        days = Math.max(1, days - 1);
        daysBinds.forEach(el => el.textContent = days);
        break;
      case 'days-inc':
        days = Math.min(14, days + 1);
        daysBinds.forEach(el => el.textContent = days);
        break;
      case 'generate':
        e.preventDefault();
        handleGenerate();
        break;
      case 'clear':
        e.preventDefault();
        handleClear();
        break;
    }
  });

  addPlanButton();
}

// ── 5. Plan my trip button ─────────────────
function addPlanButton() {
  const pinnedSection = document.querySelector('.state--pinned');
  if (!pinnedSection) return;

  const btn = document.createElement('button');
  btn.className = 'btn btn--blue';
  btn.style.marginTop = '14px';
  btn.innerHTML = `
    <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
      <path d="M12 3l1.8 5.4L19 10l-5.2 1.6L12 17l-1.8-5.4L5 10l5.2-1.6L12 3z" fill="#FBBC04"/>
    </svg>
    <span>Plan my trip</span>
  `;
  btn.addEventListener('click', () => { render(); setState('itinerary'); });
  pinnedSection.appendChild(btn);

  const footnote = document.createElement('div');
  footnote.className = 'footnote';
  footnote.style.marginTop = '10px';
  footnote.innerHTML = `<a data-action="clear" href="#">Clear all pins</a>`;
  pinnedSection.appendChild(footnote);
}

// ── 6. Segment buttons ─────────────────────
function bindSegButtons() {
  document.querySelectorAll('.seg-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.seg-btn').forEach(b => b.classList.remove('is-active'));
      btn.classList.add('is-active');
      tripStyle = btn.dataset.style;
    });
  });
}

// ── 7. Remove pin ──────────────────────────
function removePin(id) {
  chrome.storage.local.get({ pinnedLocations: [] }, ({ pinnedLocations }) => {
    const updated = pinnedLocations.filter(p => p.id !== id);
    chrome.storage.local.set({ pinnedLocations: updated }, () => { pins = updated; render(); });
  });
}

// ── 8. Clear all ───────────────────────────
function handleClear() {
  if (!confirm('Remove all pinned places?')) return;
  chrome.storage.local.set({ pinnedLocations: [] }, () => { pins = []; render(); });
}

// ── 9. Generate ────────────────────────────
async function handleGenerate() {
  chrome.storage.local.get({ groqApiKey: '' }, async ({ groqApiKey }) => {
    if (!groqApiKey) { showApiKeyPrompt(); return; }

    const generateBtn = document.querySelector('[data-action="generate"]');
    setGenerating(true, generateBtn);

    try {
      const itinerary = await callGroqApi(groqApiKey, pins, days, tripStyle);
      showItineraryOutput(itinerary);
    } catch (err) {
      alert(`Something went wrong: ${err.message}\n\nCheck your API key and try again.`);
    } finally {
      setGenerating(false, generateBtn);
    }
  });
}

// ── 10. Groq API call ──────────────────────
async function callGroqApi(apiKey, pins, days, style) {
  const prompt = buildPrompt(pins.map(p => p.name), days, style);
  const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: 'llama-3.3-70b-versatile',
      max_tokens: 1024,
      messages: [{ role: 'user', content: prompt }],
    }),
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err?.error?.message || `API error ${res.status}`);
  }

  const data = await res.json();
  return data.choices?.[0]?.message?.content ?? 'No itinerary returned.';
}

// ── 11. Prompt ─────────────────────────────
function buildPrompt(placeNames, days, style) {
  const list = placeNames.map((n, i) => `${i + 1}. ${n}`).join('\n');
  const styleDesc = {
    Relaxed:  'relaxed pace with fewer stops and more downtime',
    Balanced: 'balanced mix of sightseeing, food, and rest',
    Packed:   'packed schedule that maximises the number of sights',
  }[style] || 'balanced mix';

  return `You are an expert travel planner. Create a ${days}-day itinerary using these pinned places. Style: ${styleDesc}.

Places:
${list}

Format exactly like this:

Day 1 — [Theme]
• Morning: ...
• Afternoon: ...
• Evening: ...

Keep each point concise but specific. Group nearby places. Add one practical tip per day.`;
}

// ── 12. Itinerary output ───────────────────
function showItineraryOutput(text) {
  // Remove existing output if any
  document.getElementById('mip-output')?.remove();
  document.getElementById('mip-feedback')?.remove();

  // Output box
  const outputEl = document.createElement('div');
  outputEl.id = 'mip-output';
  outputEl.style.cssText = `
    margin-top:14px; padding:12px;
    background:rgba(255,255,255,0.55);
    border-radius:10px;
    border:1px solid rgba(255,255,255,0.7);
    font-size:12px; line-height:1.65;
    color:#202124; max-height:220px;
    overflow-y:auto; white-space:pre-wrap;
    word-break:break-word;
  `;
  outputEl.textContent = text;

  // Feedback prompt
  const feedbackEl = document.createElement('div');
  feedbackEl.id = 'mip-feedback';
  feedbackEl.style.cssText = `
    margin-top:8px; padding:10px 12px;
    background:rgba(255,255,255,0.45);
    border-radius:10px;
    border:1px solid rgba(255,255,255,0.7);
    display:flex; align-items:center;
    justify-content:space-between;
  `;
  feedbackEl.innerHTML = `
    <span style="font-size:11px;color:#202124;">💬 How was your itinerary?</span>
    <a href="GOOGLE_FORM_LINK_HERE" target="_blank"
      style="font-size:11px;color:#4285F4;font-weight:600;text-decoration:none;">
      Share feedback →
    </a>
  `;

  const itinerarySection = document.querySelector('.state--itinerary');
  itinerarySection.appendChild(outputEl);
  itinerarySection.appendChild(feedbackEl);

  outputEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

// ── 13. API key prompt ─────────────────────
function showApiKeyPrompt() {
  document.getElementById('mip-apikey-prompt')?.remove();
  const wrap = document.createElement('div');
  wrap.id = 'mip-apikey-prompt';
  wrap.style.cssText = `
    margin-top:14px; padding:12px;
    background:rgba(255,255,255,0.65);
    border-radius:10px;
    border:1px solid rgba(255,255,255,0.8);
  `;
  wrap.innerHTML = `
    <div style="font-size:12px;color:#202124;font-weight:600;margin-bottom:6px;">Add your Groq API key</div>
    <div style="font-size:11px;color:#5f6368;margin-bottom:8px;line-height:1.5;">
      Free at <strong>groq.com</strong> → API Keys → Create key.<br>Stored locally on your device only.
    </div>
    <div style="display:flex;gap:6px;">
      <input id="mip-apikey-input" type="password" placeholder="gsk_..."
        style="flex:1;padding:7px 10px;border:1px solid rgba(0,0,0,0.15);border-radius:7px;font-size:12px;font-family:monospace;background:rgba(255,255,255,0.8);outline:none;" />
      <button id="mip-apikey-save"
        style="padding:7px 12px;background:#4285F4;color:#fff;border:none;border-radius:7px;font-size:12px;font-weight:600;cursor:pointer;">
        Save
      </button>
    </div>
  `;
  document.querySelector('.state--itinerary').appendChild(wrap);
  document.getElementById('mip-apikey-save').addEventListener('click', () => {
    const key = document.getElementById('mip-apikey-input').value.trim();
    if (!key) return;
    chrome.storage.local.set({ groqApiKey: key }, () => { wrap.remove(); handleGenerate(); });
  });
}

// ── 14. Loading state ──────────────────────
function setGenerating(isLoading, btn) {
  if (!btn) return;
  btn.disabled = isLoading;
  btn.querySelector('span').textContent = isLoading ? 'Generating…' : 'Generate itinerary';
}

// ── 15. Helpers ────────────────────────────
function escapeHtml(str) {
  return str
    .replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
