import uPlot from "/static/vendor/uplot/uPlot.esm.js";

import { chartSize, rem, themeColor, themedAxis, valueLabels } from "./chart-theme.js";
import { createTranslator, formatNumber, locale } from "./i18n.js";

const t = createTranslator();
const SLOT_S = 15 * 60;

function escapeHtml(value) {
  return String(value).replace(
    /[&<>"]/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c],
  );
}

const one = (value) => formatNumber(value, { maximumFractionDigits: 1 });
const whole = (value) => formatNumber(value, { maximumFractionDigits: 0 });

function kw(value) {
  return t("dashboards.pv.units.kw", { value: one(value) });
}

function kwh(value) {
  if (value >= 10000) {
    return t("dashboards.pv.units.mwh", { value: one(value / 1000) });
  }
  return t("dashboards.pv.units.kwh", { value: value < 10 ? one(value) : whole(value) });
}

function mass(kg) {
  if (kg >= 1000) {
    return t("dashboards.pv.units.t", { value: one(kg / 1000) });
  }
  return t("dashboards.pv.units.kg", { value: kg < 10 ? one(kg) : whole(kg) });
}

function pct(value) {
  return value === null || value === undefined
    ? "–"
    : t("dashboards.pv.units.percent", { value: whole(value * 100) });
}

/** "14:30" for an epoch-second timestamp, in the server's time zone (not the browser's). */
function clockTime(ts, timeZone) {
  return Temporal.Instant.fromEpochMilliseconds(ts * 1000)
    .toZonedDateTimeISO(timeZone)
    .toLocaleString(locale, { hour: "2-digit", minute: "2-digit" });
}

/** One chart per container: replaced on every render, resized by a single observer. Its size comes from the CSS. */
const charts = new Map();

function mountChart(container, options, data) {
  charts.get(container)?.destroy();
  container.replaceChildren();
  const chart = new uPlot({ ...options, ...chartSize(container) }, data, container);
  charts.set(container, chart);
  if (!container.dataset.observed) {
    container.dataset.observed = "1";
    new ResizeObserver(() => charts.get(container)?.setSize(chartSize(container))).observe(
      container,
    );
  }
}

function showEmpty(container, text) {
  charts.get(container)?.destroy();
  charts.delete(container);
  const empty = document.createElement("p");
  empty.className = "fg-2 mb-0";
  empty.textContent = text;
  container.replaceChildren(empty);
}

function flowItem(label, value, highlight = false) {
  const item = document.createElement("li");
  item.className = "kv";
  const name = document.createElement("span");
  name.textContent = label;
  const amount = document.createElement("strong");
  amount.textContent = value;
  if (highlight) {
    amount.className = "fg-warning";
  }
  item.append(name, amount);
  return item;
}

function renderNow(d) {
  const list = document.getElementById("now-flow");
  const live = d.live;
  if (!live) {
    document.getElementById("now-pv").textContent = "–";
    const text =
      d.lastTs === null
        ? t("dashboards.pv.now.noData")
        : t("dashboards.pv.now.noDataSince", { time: clockTime(d.lastTs, d.timeZone) });
    list.replaceChildren(flowItem(text, ""));
    return;
  }
  document.getElementById("now-pv").textContent = kw(live.pvKw);
  const items = [];
  if (live.loadKw !== null) {
    items.push(flowItem(t("dashboards.pv.now.load"), kw(live.loadKw)));
  }
  if (live.gridKw !== null) {
    items.push(
      live.gridKw < -0.05
        ? flowItem(t("dashboards.pv.now.export"), kw(-live.gridKw), true)
        : flowItem(t("dashboards.pv.now.import"), kw(Math.max(live.gridKw, 0))),
    );
  }
  if (live.loadKw) {
    items.push(
      flowItem(
        t("dashboards.pv.now.solarShare"),
        pct(Math.min(live.pvKw, live.loadKw) / live.loadKw),
      ),
    );
  }
  list.replaceChildren(...items);
}

/** Today's 15-minute averages on a full-day axis; slots without samples are null, so uPlot leaves a gap. */
function renderCurve(d) {
  const container = document.getElementById("today-curve");
  if (d.curve.length === 0) {
    showEmpty(container, t("dashboards.pv.today.noData"));
    return;
  }
  const bySlot = new Map(d.curve.map((point) => [point.t, point]));
  const xs = [];
  for (let ts = d.dayStart; ts < d.dayEnd; ts += SLOT_S) {
    xs.push(ts);
  }
  const pvColor = themeColor("--bs-warning-bg");
  const loadColor = themeColor("--bs-gray-500");
  // Axis ticks at full local hours (03:00, 06:00, …), correct on DST days too
  const date = Temporal.PlainDate.from(d.date);
  const ticks = [3, 6, 9, 12, 15, 18, 21].map(
    (hour) =>
      date.toZonedDateTime({ timeZone: d.timeZone, plainTime: { hour } }).epochMilliseconds / 1000,
  );
  mountChart(
    container,
    {
      legend: { show: false },
      cursor: { show: false },
      scales: {
        x: { time: false, range: [d.dayStart, d.dayEnd] },
        y: { range: (_, __, max) => [0, Math.max(1, max * 1.1)] },
      },
      axes: [
        themedAxis({
          splits: () => ticks,
          values: (_, values) => values.map((ts) => clockTime(ts, d.timeZone)),
        }),
        themedAxis({
          size: 2.5,
          label: t("dashboards.pv.today.yAxis"),
          values: (_, values) => values.map((v) => one(v)),
        }),
      ],
      series: [
        {},
        {
          label: t("dashboards.pv.today.legendPv"),
          stroke: pvColor,
          fill: `color-mix(in oklch, ${pvColor} 35%, transparent)`,
          width: 2,
          points: { show: false },
        },
        {
          label: t("dashboards.pv.today.legendLoad"),
          stroke: loadColor,
          width: 2,
          points: { show: false },
        },
      ],
    },
    [
      xs,
      xs.map((ts) => bySlot.get(ts)?.pvKw ?? null),
      xs.map((ts) => bySlot.get(ts)?.loadKw ?? null),
    ],
  );
}

/** Yield per month as bars; the previous year (if any) as a grey bar next to it. */
function renderMonths(d) {
  const container = document.getElementById("months");
  const values = [...d.monthly, ...(d.monthlyPrev ?? [])].filter((v) => v !== null);
  document.getElementById("month-series").textContent = t("dashboards.pv.months.series", {
    year: d.year,
  });
  document.getElementById("month-prev-legend").hidden = d.monthlyPrev === null;
  if (values.length === 0) {
    showEmpty(container, t("dashboards.pv.months.noData"));
    return;
  }
  const xs = Array.from({ length: 12 }, (_, i) => i + 1);
  const pvColor = themeColor("--bs-warning-bg");
  const maxBarWidth = rem(3.5);
  const series = [
    {},
    {
      label: t("dashboards.pv.months.series", { year: d.year }),
      fill: pvColor,
      stroke: pvColor,
      paths: uPlot.paths.bars({
        size: [d.monthlyPrev ? 0.35 : 0.6, maxBarWidth],
        align: d.monthlyPrev ? 1 : 0,
      }),
      points: { show: false },
    },
  ];
  const data = [xs, d.monthly];
  if (d.monthlyPrev) {
    const prevColor = themeColor("--bs-gray-500");
    series.push({
      label: t("dashboards.pv.months.prevSeries"),
      fill: prevColor,
      stroke: prevColor,
      paths: uPlot.paths.bars({ size: [0.35, maxBarWidth], align: -1 }),
      points: { show: false },
    });
    data.push(d.monthlyPrev);
  }
  // This year's yield on top of each bar; the current month, still running, stands out.
  // A bar starts at its month (align 1, next to last year's) or is centred on it (align 0, alone).
  const lastKnown = d.monthly.findLastIndex((v) => v !== null);
  const share = d.monthlyPrev ? 0.35 : 0.6;
  const labels = valueLabels((u) => {
    const ratio = window.devicePixelRatio || 1;
    const column = u.valToPos(2, "x", true) - u.valToPos(1, "x", true);
    const barWidth = Math.min(column * share, maxBarWidth * ratio);
    const shift = d.monthlyPrev ? barWidth / 2 : 0;
    return d.monthly.flatMap((value, i) =>
      value === null || value <= 0
        ? []
        : [
            {
              x: u.valToPos(xs[i], "x", true) + shift,
              y: u.valToPos(value, "y", true),
              text: whole(value),
              strong: i === lastKnown,
            },
          ],
    );
  });
  const monthName = (month) =>
    Temporal.PlainDate.from({ year: d.year, month, day: 1 }).toLocaleString(locale, {
      month: "short",
    });
  mountChart(
    container,
    {
      legend: { show: false },
      cursor: { show: false },
      plugins: [labels],
      scales: {
        x: { time: false, range: [0.5, 12.5] },
        y: { range: (_, __, max) => [0, Math.max(1, max * 1.2)] },
      },
      axes: [
        themedAxis({ splits: () => xs, values: (_, ticks) => ticks.map(monthName) }),
        themedAxis({
          size: 3.5,
          label: t("dashboards.pv.months.yAxis"),
          values: (_, ticks) => ticks.map((v) => whole(v)),
        }),
      ],
      series,
    },
    data,
  );
}

function flightText(comparison) {
  if (!comparison) {
    return "";
  }
  const label = escapeHtml(comparison.label);
  if (comparison.factor < 1) {
    return t("dashboards.pv.year.flightShare", { percent: pct(comparison.factor), label });
  }
  const count = one(comparison.factor);
  return count === one(1)
    ? t("dashboards.pv.year.flightsOne", { label })
    : t("dashboards.pv.year.flightsMany", { count, label });
}

function render(d) {
  document.getElementById("dash-date").textContent = Temporal.PlainDate.from(d.date).toLocaleString(
    locale,
    {
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric",
    },
  );
  for (const el of document.querySelectorAll(".year")) {
    el.textContent = String(d.year);
  }
  document.getElementById("pv-off").hidden = d.configured;
  document.getElementById("pv-on").hidden = !d.configured;
  document.getElementById("demo-badge").hidden = !d.demo;
  document.getElementById("footnote").textContent = t("dashboards.pv.footnote", {
    co2: whole(d.co2GPerKwh),
    ev: whole(d.evKwhPer100km),
  });
  if (!d.configured) {
    return;
  }

  renderNow(d);
  renderCurve(d);
  const today = d.today;
  document.getElementById("today-facts").innerHTML = t("dashboards.pv.today.facts", {
    pv: kwh(today.pvKwh),
    selfUse: pct(today.selfUseShare),
    export: kwh(today.exportKwh),
    peak: kw(today.peakKw),
  });

  const year = d.yearTotal;
  document.getElementById("y-pv").textContent = kwh(year.pvKwh);
  document.getElementById("y-pv-text").innerHTML = [
    d.compare.evKm ? t("dashboards.pv.year.evRange", { km: whole(d.compare.evKm) }) : "",
    year.specificYield
      ? t("dashboards.pv.year.specificYield", { value: whole(year.specificYield) })
      : "",
  ]
    .filter(Boolean)
    .join(" · ");
  document.getElementById("y-co2").textContent = mass(year.co2AvoidedKg);
  document.getElementById("y-co2-text").innerHTML = flightText(d.compare.flights);
  document.getElementById("y-self").textContent = pct(year.selfUseShare);
  document.getElementById("y-self-text").innerHTML = t("dashboards.pv.year.selfUse", {
    autarky: pct(year.autarky),
  });
  // Export and import in the same unit
  const big = Math.max(year.exportKwh, year.importKwh) >= 10000;
  const unit = (value) =>
    big ? t("dashboards.pv.units.mwh", { value: one(value / 1000) }) : kwh(value);
  document.getElementById("y-export").textContent = unit(year.exportKwh);
  document.getElementById("y-export-text").innerHTML = t("dashboards.pv.year.grid", {
    import: unit(year.importKwh),
  });

  renderMonths(d);
}

function load() {
  fetch("/api/dashboard/pv")
    .then((res) => (res.ok ? res.json() : Promise.reject(new Error(String(res.status)))))
    .then(render)
    .catch(() => {
      // Keep the last rendering; the next poll retries
    });
}

load();
setInterval(load, 60 * 1000);
