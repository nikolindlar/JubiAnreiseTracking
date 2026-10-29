/**
 * PV data sources (anreise/pv.py's FroniusSource / DemoSource).
 *
 * The data comes from the local Fronius Solar API v1 (JSON, read only). It has
 * to be enabled in the inverter's menu (Communication → Solar API).
 * - GetPowerFlowRealtimeData.fcgi: current power (P_PV, P_Grid, P_Load) and the
 *   generation counter E_Total. Hybrid devices report no E_Day/E_Year, so daily
 *   and yearly values are computed here (pv-recorder.ts).
 * - GetMeterRealtimeData.cgi?Scope=System: the smart meter's import/export
 *   counters. Depending on the firmware the fields are called
 *   EnergyReal_WAC_Sum_Consumed/_Produced or SMARTMETER_ENERGYACTIVE_*_SUM_F64.
 * Without counters, energy is integrated from power over time (less exact, but robust).
 */

export interface PvReading {
  /** PV power in W, never negative (null at night on some devices → 0). */
  readonly pvW: number;
  /** + from the grid, − into the grid; null if unknown. */
  readonly gridW: number | null;
  /** Power used in the house, null if unknown. */
  readonly loadW: number | null;
  readonly pvTotalWh: number | null;
  readonly importTotalWh: number | null;
  readonly exportTotalWh: number | null;
}

export interface PvSource {
  read(now: Temporal.ZonedDateTime): Promise<PvReading>;
}

const METER_KEYS = {
  import: ["EnergyReal_WAC_Sum_Consumed", "SMARTMETER_ENERGYACTIVE_CONSUMED_SUM_F64"],
  export: ["EnergyReal_WAC_Sum_Produced", "SMARTMETER_ENERGYACTIVE_PRODUCED_SUM_F64"],
} as const;

function num(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function record(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

export type PowerFlow = Pick<PvReading, "pvW" | "gridW" | "loadW" | "pvTotalWh">;

/** GetPowerFlowRealtimeData.fcgi → power values. Throws if Body.Data.Site is missing. */
export function parsePowerFlow(payload: unknown): PowerFlow {
  const site = record(record(record(payload).Body).Data).Site;
  if (typeof site !== "object" || site === null) {
    throw new Error("Solar API: Body.Data.Site missing");
  }
  const values = record(site);
  const pv = num(values.P_PV);
  const grid = num(values.P_Grid);
  const load = num(values.P_Load);
  return {
    pvW: Math.max(pv ?? 0, 0),
    gridW: grid,
    // P_Load is negative while consuming; without it, derive it from PV + grid
    loadW: load !== null ? Math.abs(load) : grid !== null ? (pv ?? 0) + grid : null,
    pvTotalWh: num(values.E_Total),
  };
}

export type MeterCounters = Pick<PvReading, "importTotalWh" | "exportTotalWh">;

/** GetMeterRealtimeData.cgi?Scope=System → the first meter's counters (null where missing). */
export function parseMeter(payload: unknown): MeterCounters {
  const data = record(record(record(payload).Body).Data);
  const meter = record(Object.values(data)[0]);
  const counter = (keys: readonly string[]) =>
    keys.map((key) => num(meter[key])).find((value) => value !== null) ?? null;
  return { importTotalWh: counter(METER_KEYS.import), exportTotalWh: counter(METER_KEYS.export) };
}

export class FroniusSource implements PvSource {
  private readonly base: string;

  constructor(
    host: string,
    private readonly timeoutMs = 5000,
    private readonly fetchFn: typeof fetch = fetch,
  ) {
    this.base = `http://${host}/solar_api/v1`;
  }

  private async get(path: string): Promise<unknown> {
    const response = await this.fetchFn(this.base + path, {
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    if (!response.ok) {
      throw new Error(`Solar API: HTTP ${response.status} for ${path}`);
    }
    return response.json();
  }

  async read(): Promise<PvReading> {
    const flow = parsePowerFlow(await this.get("/GetPowerFlowRealtimeData.fcgi"));
    let counters: MeterCounters = { importTotalWh: null, exportTotalWh: null };
    try {
      counters = parseMeter(await this.get("/GetMeterRealtimeData.cgi?Scope=System"));
    } catch {
      // Meter counters are optional (no smart meter, older firmware)
    }
    return { ...flow, ...counters };
  }
}

/** Small seedable PRNG (mulberry32), so the demo source is reproducible in tests. */
function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let x = state;
    x = Math.imul(x ^ (x >>> 15), x | 1);
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

/** A simulated system (about 20 kWp) for testing without an inverter. */
export class DemoSource implements PvSource {
  private readonly random: () => number;

  constructor(
    private readonly peakW = 17000,
    seed?: number,
  ) {
    this.random = seed === undefined ? Math.random : seededRandom(seed);
  }

  read(now: Temporal.ZonedDateTime): Promise<PvReading> {
    const hour = now.hour + now.minute / 60;
    const season = 0.55 + 0.45 * Math.cos(((now.dayOfYear - 172) / 365) * 2 * Math.PI);
    const sun =
      hour > 6.5 && hour < 19.5 ? Math.max(0, Math.sin((Math.PI * (hour - 6.5)) / 13)) : 0;
    const clouds = 0.75 + 0.25 * this.random();
    const pv = this.peakW * season * sun * clouds;
    const load = 1500 + (hour >= 7 && hour < 20 ? 5500 : 0) * (0.8 + 0.4 * this.random());
    return Promise.resolve({
      pvW: pv,
      loadW: load,
      gridW: load - pv,
      pvTotalWh: null,
      importTotalWh: null,
      exportTotalWh: null,
    });
  }
}

/** The `pv_source` setting: "" = off, "demo" = simulated, anything else = the inverter's host. */
export function makeSource(setting: string): PvSource | undefined {
  const value = setting.trim();
  if (!value) {
    return undefined;
  }
  return value.toLowerCase() === "demo" ? new DemoSource() : new FroniusSource(value);
}

export function isDemo(setting: string): boolean {
  return setting.trim().toLowerCase() === "demo";
}
