import type { Settings } from '../settings/settings.service.js';

/** Admin form limit for the notice text (anreise/db.py's NOTICE_MAX_CHARS). */
export const NOTICE_MAX_CHARS = 400;

/** The current notice text for the tablet, or undefined (empty or expired). */
export function kioskNotice(settings: Settings, today: Temporal.PlainDate): string | undefined {
  const text = settings.kioskNotice.trim();
  const until = settings.kioskNoticeUntil.trim();
  if (!text || (until && until < today.toString())) {
    return undefined;
  }
  return text;
}
