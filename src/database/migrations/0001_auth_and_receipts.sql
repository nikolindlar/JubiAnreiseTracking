-- Users/roles/sessions replace the two shared Flask passwords; arrival_receipts
-- backs idempotent booking retries (commute durability, phase 3). See docs/
-- reimplementation-nestjs.md §3 and §7.

CREATE TABLE IF NOT EXISTS users (
    id            INTEGER PRIMARY KEY,
    username      TEXT    NOT NULL UNIQUE,
    display_name  TEXT    NOT NULL DEFAULT '',
    password_hash TEXT    NOT NULL,
    active        INTEGER NOT NULL DEFAULT 1,
    created_at    TEXT    NOT NULL,
    last_login_at TEXT    NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS user_roles (
    user_id INTEGER NOT NULL REFERENCES users(id),
    role    TEXT    NOT NULL,
    PRIMARY KEY (user_id, role)
);

-- data holds the serialized session (express-session shape: userId, roles, cookie).
-- id_hash is a SHA-256 of the session id, never the id itself, so a read of this
-- table cannot be used to forge a valid session cookie.
CREATE TABLE IF NOT EXISTS sessions (
    id_hash      TEXT PRIMARY KEY,
    user_id      INTEGER REFERENCES users(id),
    data         TEXT    NOT NULL,
    expires_at   TEXT    NOT NULL,
    created_at   TEXT    NOT NULL,
    device_label TEXT    NOT NULL DEFAULT ''
);

-- Admin actions only (users, factors, imports, ...); never bookings.
CREATE TABLE IF NOT EXISTS audit_log (
    id      INTEGER PRIMARY KEY,
    at      TEXT    NOT NULL,
    user_id INTEGER REFERENCES users(id),
    action  TEXT    NOT NULL,
    details TEXT    NOT NULL DEFAULT ''
);

-- Booking idempotency only: a random client-chosen booking id and the day.
-- Deliberately no mode, no employee (privacy by design).
CREATE TABLE IF NOT EXISTS arrival_receipts (
    id  TEXT PRIMARY KEY,
    day TEXT NOT NULL
);
