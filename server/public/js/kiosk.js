import { createTranslator, readJson } from './i18n.js';

// Outbox durability (docs/reimplementation-nestjs.md §7): a booking is saved to
// localStorage *before* the network call, so a crash or reload right after the
// tap does not lose it. Entries carry their original "day"; one that becomes
// too old for the server to accept (more than a day offline) is a known, rare
// edge case this client does not special-case further.

const t = createTranslator();
const { today, csrf } = readJson('kiosk-data');

const OUTBOX_KEY = 'anreiseOutbox';
const DEFAULT_UNDO_SECONDS = 20;
const FLUSH_INTERVAL_MS = 5000;

function loadOutbox() {
  try {
    return JSON.parse(localStorage.getItem(OUTBOX_KEY) ?? '[]');
  } catch {
    return [];
  }
}

function saveOutbox(entries) {
  try {
    localStorage.setItem(OUTBOX_KEY, JSON.stringify(entries));
  } catch {
    // Storage full or unavailable: the booking is still attempted immediately, just without offline retry
  }
}

function removeFromOutbox(bookingId) {
  saveOutbox(loadOutbox().filter((entry) => entry.bookingId !== bookingId));
  renderOutboxBadge();
}

const stepEmployee = document.getElementById('step-employee');
const stepMode = document.getElementById('step-mode');
const stepConfirm = document.getElementById('step-confirm');
const modeEmployeeName = document.getElementById('mode-employee-name');
const confirmText = document.getElementById('confirm-text');
const undoButton = document.getElementById('undo-button');
const outboxBadge = document.getElementById('outbox-badge');
const backButton = document.getElementById('back-button');

let selectedEmployee;
let undoTimer;

function showStep(step) {
  for (const el of [stepEmployee, stepMode, stepConfirm]) {
    el.classList.add('d-none');
  }
  step.classList.remove('d-none');
}

function renderOutboxBadge() {
  const count = loadOutbox().length;
  outboxBadge.classList.toggle('d-none', count === 0);
  if (count > 0) {
    outboxBadge.textContent = t('kiosk.pendingCount', { count });
  }
}

async function checkedJson(response) {
  if (!response.ok) {
    throw new Error(String(response.status));
  }
  return response.json();
}

function postJson(url, body) {
  return fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-csrf-token': csrf },
    body: JSON.stringify(body),
  }).then(checkedJson);
}

function deleteJson(url, body) {
  return fetch(url, {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json', 'x-csrf-token': csrf },
    body: JSON.stringify(body),
  }).then(checkedJson);
}

/** Only the fields the server accepts (the outbox entry also carries employeeName for display). */
function send(entry) {
  const { bookingId, employeeId, modeId, day } = entry;
  return postJson('/api/arrivals', { bookingId, employeeId, modeId, day });
}

function startUndoCountdown(bookingId, undoToken, undoSeconds) {
  clearInterval(undoTimer);
  let remaining = undoSeconds;
  undoButton.classList.remove('d-none');
  undoButton.onclick = async () => {
    clearInterval(undoTimer);
    try {
      await deleteJson(`/api/arrivals/${encodeURIComponent(bookingId)}`, { undoToken });
    } catch {
      // Already gone (expired, or the server restarted): nothing more to do, the booking stays booked
    }
    confirmText.textContent = t('kiosk.undone');
    undoButton.classList.add('d-none');
    setTimeout(() => showStep(stepEmployee), 1500);
  };
  const tick = () => {
    if (remaining <= 0) {
      clearInterval(undoTimer);
      showStep(stepEmployee);
      return;
    }
    undoButton.textContent = t('kiosk.undoIn', { seconds: remaining });
    remaining -= 1;
  };
  tick();
  undoTimer = setInterval(tick, 1000);
}

/** A booking still sitting in the outbox was never confirmed, so undoing it is purely local. */
function undoOutboxEntry(bookingId) {
  removeFromOutbox(bookingId);
  confirmText.textContent = t('kiosk.undone');
  undoButton.classList.add('d-none');
  setTimeout(() => showStep(stepEmployee), 1500);
}

async function bookAndConfirm(entry) {
  showStep(stepConfirm);
  confirmText.textContent = `${entry.employeeName} · ${t('kiosk.pending')}`;
  undoButton.classList.add('d-none');
  undoButton.onclick = () => undoOutboxEntry(entry.bookingId);
  try {
    const result = await send(entry);
    removeFromOutbox(entry.bookingId);
    confirmText.textContent = `${entry.employeeName} · ${t('kiosk.saved')}`;
    if (result.undoToken) {
      startUndoCountdown(entry.bookingId, result.undoToken, result.undoSeconds ?? DEFAULT_UNDO_SECONDS);
    }
  } catch {
    // Stays in the outbox; flushOutbox() keeps retrying. The undo button above already removes it locally.
    confirmText.textContent = `${entry.employeeName} · ${t('kiosk.offline')}`;
  }
}

backButton.addEventListener('click', () => showStep(stepEmployee));

for (const button of document.querySelectorAll('[data-employee-id]')) {
  button.addEventListener('click', () => {
    selectedEmployee = { id: Number(button.dataset.employeeId), name: button.dataset.employeeName };
    modeEmployeeName.textContent = selectedEmployee.name;
    showStep(stepMode);
  });
}

for (const button of document.querySelectorAll('[data-mode-id]')) {
  button.addEventListener('click', () => {
    if (!selectedEmployee) {
      return;
    }
    const entry = {
      bookingId: crypto.randomUUID(),
      employeeId: selectedEmployee.id,
      employeeName: selectedEmployee.name,
      modeId: Number(button.dataset.modeId),
      day: today,
    };
    const outbox = loadOutbox();
    outbox.push(entry);
    saveOutbox(outbox);
    renderOutboxBadge();
    void bookAndConfirm(entry);
  });
}

async function flushOutbox() {
  for (const entry of loadOutbox()) {
    try {
      await send(entry);
      removeFromOutbox(entry.bookingId);
    } catch {
      return; // still offline (or this entry keeps failing): try again on the next tick
    }
  }
}

renderOutboxBadge();
setInterval(flushOutbox, FLUSH_INTERVAL_MS);
window.addEventListener('online', () => void flushOutbox());
