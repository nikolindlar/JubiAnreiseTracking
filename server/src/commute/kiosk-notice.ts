import type { Settings } from '../settings/settings.service.js';

/** The current notice text for the tablet, or undefined (empty or expired). */
export function kioskNotice(settings: Settings, today: Temporal.PlainDate): string | undefined {
  const text = settings.kioskNotice.trim();
  const until = settings.kioskNoticeUntil.trim();
  if (!text || (until && until < today.toString())) {
    return undefined;
  }
  return text;
}
