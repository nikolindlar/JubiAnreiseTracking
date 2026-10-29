/** Drop-in for ClockService with a settable "now". */
export class FixedClock {
  constructor(
    private current: Temporal.Instant,
    readonly timeZone = "Europe/Berlin",
  ) {}

  /** Clock standing at the given local wall time in the clock's time zone. */
  static at(localDateTime: string, timeZone = "Europe/Berlin"): FixedClock {
    return new FixedClock(
      Temporal.PlainDateTime.from(localDateTime).toZonedDateTime(timeZone).toInstant(),
      timeZone,
    );
  }

  set(localDateTime: string): void {
    this.current = Temporal.PlainDateTime.from(localDateTime)
      .toZonedDateTime(this.timeZone)
      .toInstant();
  }

  advance(duration: Temporal.DurationLike): void {
    this.current = this.current.add(duration);
  }

  instant(): Temporal.Instant {
    return this.current;
  }

  now(): Temporal.ZonedDateTime {
    return this.current.toZonedDateTimeISO(this.timeZone);
  }

  today(): Temporal.PlainDate {
    return this.now().toPlainDate();
  }
}
