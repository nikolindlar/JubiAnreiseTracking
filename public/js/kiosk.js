import { createTranslator, readJson } from "./i18n.js";

// Outbox durability (docs/reimplementation-nestjs.md §7): a booking is saved to
// localStorage *before* the network call, so a crash or reload right after the
// tap does not lose it. Entries carry their original "day"; one that becomes
// too old for the server to accept (more than a day offline) is a known, rare
// edge case this client does not special-case further.

const t = createTranslator();
const { today, csrf } = readJson("kiosk-data");

const OUTBOX_KEY = "anreiseOutbox";
const DEFAULT_UNDO_SECONDS = 20;
const FLUSH_INTERVAL_MS = 5000;
// Fresh names, modes and notice every 15 minutes (the admin page promises this to whoever edits the
// notice), but never under someone's finger: only from the start screen, or once the tablet was left alone.
const RELOAD_AFTER_MS = 15 * 60 * 1000;
const ABANDONED_AFTER_MS = 60 * 1000;
/** The server refused the booking itself (unknown person or mode, day too old): retrying cannot help. */
const REFUSED_STATUS = new Set([400, 404, 409, 422]);

class HttpError extends Error {
  constructor(status) {
    super(String(status));
    this.status = status;
  }
}

function isRefused(error) {
  return error instanceof HttpError && REFUSED_STATUS.has(error.status);
}

function loadOutbox() {
  try {
    return JSON.parse(localStorage.getItem(OUTBOX_KEY) ?? "[]");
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

const stepEmployee = document.getElementById("step-employee");
const stepMode = document.getElementById("step-mode");
const stepConfirm = document.getElementById("step-confirm");
const modeEmployeeName = document.getElementById("mode-employee-name");
const confirmIcon = document.getElementById("confirm-icon");
const confirmName = document.getElementById("confirm-name");
const confirmText = document.getElementById("confirm-text");
const undoButton = document.getElementById("undo-button");
const undoLabel = document.getElementById("undo-label");
const undoProgress = document.getElementById("undo-progress");
const undoBar = document.getElementById("undo-bar");
const closeButton = document.getElementById("close-button");
const outboxBadge = document.getElementById("outbox-badge");
const backButton = document.getElementById("back-button");

let selectedEmployee;
let undoTimer;
let returnTimer;
/** The booking the confirmation card shows; a late response for an earlier one must not overwrite it. */
let shownBookingId;

const CONFIRM_ICONS = {
  pending: "bi-cloud-upload fg-2",
  saved: "bi-check-circle-fill fg-success",
  offline: "bi-wifi-off fg-warning",
  failed: "bi-exclamation-triangle-fill fg-danger",
  undone: "bi-arrow-counterclockwise fg-2",
};

function showConfirmState(state, text) {
  confirmIcon.className = `bi confirm-icon ${CONFIRM_ICONS[state]}`;
  confirmText.textContent = text;
}

function hideUndo() {
  undoButton.classList.add("d-none");
  undoProgress.classList.add("d-none");
}

/** Back to the name list, cancelling the undo countdown (the booking itself stays). */
function backToStart() {
  clearInterval(undoTimer);
  clearTimeout(returnTimer);
  shownBookingId = undefined;
  showStep(stepEmployee);
}

function showUndone() {
  showConfirmState("undone", t("kiosk.undone"));
  hideUndo();
  returnTimer = setTimeout(backToStart, 1500);
}

let reloadDue = false;
let lastTouch = Date.now();

function reloadIfIdle() {
  const onStart = !stepEmployee.classList.contains("d-none");
  if (reloadDue && (onStart || Date.now() - lastTouch > ABANDONED_AFTER_MS)) {
    location.reload();
  }
}

function showStep(step) {
  for (const el of [stepEmployee, stepMode, stepConfirm]) {
    el.classList.add("d-none");
  }
  step.classList.remove("d-none");
  reloadIfIdle();
}

function renderOutboxBadge() {
  const count = loadOutbox().length;
  outboxBadge.classList.toggle("d-none", count === 0);
  if (count > 0) {
    outboxBadge.textContent = t("kiosk.pendingCount", { count });
  }
}

async function checkedJson(response) {
  if (!response.ok) {
    throw new HttpError(response.status);
  }
  return response.json();
}

function postJson(url, body) {
  return fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-csrf-token": csrf },
    body: JSON.stringify(body),
  }).then(checkedJson);
}

function deleteJson(url, body) {
  return fetch(url, {
    method: "DELETE",
    headers: { "Content-Type": "application/json", "x-csrf-token": csrf },
    body: JSON.stringify(body),
  }).then(checkedJson);
}

/** Only the fields the server accepts (the outbox entry also carries employeeName for display). */
function send(entry) {
  const { bookingId, employeeId, modeId, day } = entry;
  return postJson("/api/arrivals", { bookingId, employeeId, modeId, day });
}

function startUndoCountdown(bookingId, undoToken, undoSeconds) {
  clearInterval(undoTimer);
  let remaining = undoSeconds;
  undoButton.classList.remove("d-none");
  undoProgress.classList.remove("d-none");
  undoButton.onclick = async () => {
    clearInterval(undoTimer);
    try {
      await deleteJson(`/api/arrivals/${encodeURIComponent(bookingId)}`, { undoToken });
    } catch {
      // Already gone (expired, or the server restarted): nothing more to do, the booking stays booked
    }
    showUndone();
  };
  const tick = () => {
    if (remaining <= 0) {
      backToStart();
      return;
    }
    undoLabel.textContent = t("kiosk.undoIn", { seconds: remaining });
    undoBar.style.transform = `scaleX(${remaining / undoSeconds})`;
    remaining -= 1;
  };
  tick();
  undoTimer = setInterval(tick, 1000);
}

/** A booking still sitting in the outbox was never confirmed, so undoing it is purely local. */
function undoOutboxEntry(bookingId) {
  removeFromOutbox(bookingId);
  showUndone();
}

async function bookAndConfirm(entry) {
  clearInterval(undoTimer);
  clearTimeout(returnTimer);
  shownBookingId = entry.bookingId;
  showStep(stepConfirm);
  confirmName.textContent = entry.employeeName;
  showConfirmState("pending", t("kiosk.pending"));
  hideUndo();
  undoLabel.textContent = t("kiosk.undo");
  undoButton.onclick = () => undoOutboxEntry(entry.bookingId);
  try {
    const result = await send(entry);
    removeFromOutbox(entry.bookingId);
    if (shownBookingId !== entry.bookingId) {
      return; // closed (or the next person booked) meanwhile: the booking is saved, nothing left to show
    }
    showConfirmState("saved", t("kiosk.saved"));
    if (result.undoToken) {
      startUndoCountdown(
        entry.bookingId,
        result.undoToken,
        result.undoSeconds ?? DEFAULT_UNDO_SECONDS,
      );
    }
  } catch (error) {
    if (isRefused(error)) {
      // Kept in the outbox it could never be sent, and would hold back every booking queued behind it
      removeFromOutbox(entry.bookingId);
      if (shownBookingId === entry.bookingId) {
        showConfirmState("failed", t("kiosk.error"));
      }
      return;
    }
    // Stays in the outbox; flushOutbox() keeps retrying
    if (shownBookingId === entry.bookingId) {
      showConfirmState("offline", t("kiosk.offline"));
    }
  }
}

backButton.addEventListener("click", () => showStep(stepEmployee));
closeButton.addEventListener("click", backToStart);

for (const button of document.querySelectorAll("[data-employee-id]")) {
  button.addEventListener("click", () => {
    selectedEmployee = { id: Number(button.dataset.employeeId), name: button.dataset.employeeName };
    modeEmployeeName.textContent = selectedEmployee.name;
    showStep(stepMode);
  });
}

for (const button of document.querySelectorAll("[data-mode-id]")) {
  button.addEventListener("click", () => {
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
    } catch (error) {
      if (!isRefused(error)) {
        return; // still offline, or the server is down: try again on the next tick
      }
      // Refused for good (e.g. more than a day old): dropped, so it does not block the entries behind it
    }
    removeFromOutbox(entry.bookingId);
  }
}

renderOutboxBadge();
setInterval(flushOutbox, FLUSH_INTERVAL_MS);
window.addEventListener("online", () => void flushOutbox());

document.addEventListener("pointerdown", () => {
  lastTouch = Date.now();
});
setTimeout(() => {
  reloadDue = true;
  reloadIfIdle();
  setInterval(reloadIfIdle, FLUSH_INTERVAL_MS);
}, RELOAD_AFTER_MS);
