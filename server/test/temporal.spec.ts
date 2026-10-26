import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { ClockService } from '../src/common/clock/clock.service.js';
import { checkbox, decimalInput, plainDate, yearMonth } from '../src/common/validation/schemas.js';
import { loadConfig } from '../src/config/app-config.js';

/** ClockService with the system clock replaced. */
function clockAt(isoInstant: string, timeZone = 'Europe/Berlin'): ClockService {
  const clock = new ClockService(loadConfig({ ANREISE_TIMEZONE: timeZone }));
  clock.instant = () => Temporal.Instant.from(isoInstant);
  return clock;
}

describe('ClockService', () => {
  it('uses the configured time zone, not UTC, for "today"', () => {
    // 22:30 UTC on Oct 9 is already Oct 10 in Berlin (CEST, UTC+2)
    expect(clockAt('2026-10-09T22:30:00Z').today().toString()).toBe('2026-10-10');
    expect(clockAt('2026-10-09T22:30:00Z', 'UTC').today().toString()).toBe('2026-10-09');
  });

  it('handles the switch to summer time', () => {
    // Berlin jumps from 02:00 CET to 03:00 CEST on 2026-03-29 (01:00 UTC)
    expect(clockAt('2026-03-28T22:59:59Z').today().toString()).toBe('2026-03-28');
    expect(clockAt('2026-03-28T23:00:00Z').today().toString()).toBe('2026-03-29');
    expect(clockAt('2026-03-29T01:00:00Z').now().hour).toBe(3);
  });

  it('handles the switch back to winter time', () => {
    // Berlin goes back from 03:00 CEST to 02:00 CET on 2026-10-25 (01:00 UTC)
    expect(clockAt('2026-10-24T21:59:59Z').today().toString()).toBe('2026-10-24');
    expect(clockAt('2026-10-24T22:00:00Z').today().toString()).toBe('2026-10-25');
    expect(clockAt('2026-10-25T23:00:00Z').today().toString()).toBe('2026-10-26');
  });

  it('rejects an unknown time zone in the configuration', () => {
    expect(() => loadConfig({ ANREISE_TIMEZONE: 'Mars/Olympus' })).toThrow(/time zone/);
  });
});

describe('schema helpers', () => {
  it('plainDate decodes and encodes ISO dates', () => {
    const date = z.decode(plainDate, '2028-02-29');
    expect(date).toBeInstanceOf(Temporal.PlainDate);
    expect(z.encode(plainDate, date)).toBe('2028-02-29');
    expect(plainDate.safeParse('2026-02-29').success).toBe(false);
    expect(plainDate.safeParse('01.10.2026').success).toBe(false);
  });

  it('yearMonth decodes and encodes months', () => {
    const month = z.decode(yearMonth, '2026-10');
    expect(month.daysInMonth).toBe(31);
    expect(z.encode(yearMonth, month)).toBe('2026-10');
    expect(yearMonth.safeParse('2026-13').success).toBe(false);
  });

  it('decimalInput accepts a decimal comma and rejects text', () => {
    expect(decimalInput.parse('12,5')).toBe(12.5);
    expect(decimalInput.parse(' 7 ')).toBe(7);
    expect(decimalInput.parse(3)).toBe(3);
    expect(decimalInput.safeParse('').success).toBe(false);
    expect(decimalInput.safeParse('zwölf').success).toBe(false);
  });

  it('checkbox is true only when the field is sent', () => {
    expect(checkbox.parse('on')).toBe(true);
    expect(checkbox.parse(undefined)).toBe(false);
  });
});
