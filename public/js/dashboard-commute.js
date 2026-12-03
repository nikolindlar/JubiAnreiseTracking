import uPlot from "/static/vendor/uplot/uPlot.esm.js";

import { chartSize, themeColor, themedAxis, valueLabels } from "./chart-theme.js";
import { createTranslator, formatNumber, locale } from "./i18n.js";
import { modeIcon } from "./mode-icon.js";
import { renderSaving } from "./saving-bar.js";

const t = createTranslator();
const NBSP = " ";

function mass(gramsValue) {
  const kg = gramsValue / 1000;
  if (Math.abs(kg) >= 1000) {
    return t("dashboards.commute.units.t", {
      value: formatNumber(kg / 1000, { maximumFractionDigits: 1 }),
    });
  }
  const digits = Math.abs(kg) < 10 ? 1 : 0;
  return t("dashboards.commute.units.kg", {
    value: formatNumber(kg, { maximumFractionDigits: digits }),
  });
}

function km(value) {
  return t("dashboards.commute.units.km", {
    value: formatNumber(value, { maximumFractionDigits: 0 }),
  });
}

function pct(value) {
  return t("dashboards.commute.units.percent", {
    value: formatNumber(value * 100, { maximumFractionDigits: 0 }),
  });
}

function factorText(value) {
  return formatNumber(value, { maximumFractionDigits: value < 10 ? 1 : 0 });
}

function setAll(selector, text) {
  for (const el of document.querySelectorAll(selector)) {
    el.textContent = text;
  }
}

function renderPanel(panel, totals, extraHtml, baselineFactor) {
  const saved = mass(Math.max(totals.savedG, 0));
  panel.querySelector(".hero-value").textContent = totals.trips ? saved : "–";

  renderSaving(panel.querySelector(".saving"), {
    emitted: totals.co2G,
    baseline: totals.baselineG,
    emittedHtml: t("dashboards.commute.saving.emitted", { mass: mass(totals.co2G) }),
    baselineHtml: t("dashboards.commute.saving.baseline", { mass: mass(totals.baselineG) }),
    label: t("dashboards.commute.saving.label", {
      emitted: mass(totals.co2G),
      saved,
      baseline: mass(totals.baselineG),
    }),
  });

  panel.querySelector(".avg").innerHTML =
    totals.avgGPerKm === null
      ? t("dashboards.commute.today.noTrips")
      : `${t("dashboards.commute.avgPerKm", { value: formatNumber(totals.avgGPerKm, { maximumFractionDigits: 0 }) })} · ${t(
          "dashboards.commute.avgCar",
          { value: formatNumber(baselineFactor, { maximumFractionDigits: 0 }) },
        )}`;
  panel.querySelector(".extra").innerHTML = extraHtml;
}

function compareHtml(comparison) {
  if (!comparison) {
    return "";
  }
  return comparison.factor >= 1
    ? t("dashboards.commute.compare.timesAsFar", {
        factor: factorText(comparison.factor),
        label: comparison.label,
      })
    : t("dashboards.commute.compare.shareAsFar", {
        percent: pct(comparison.factor),
        label: comparison.label,
      });
}

function renderModes(byMode) {
  const total = byMode.reduce((sum, mode) => sum + mode.trips, 0);
  const max = Math.max(1, ...byMode.map((mode) => mode.trips));
  const list = document.querySelector("#t-modes .mode-list");
  list.replaceChildren();
  for (const mode of byMode) {
    const share = total ? mode.trips / total : 0;
    const row = document.createElement("div");
    row.className = "mode-row";
    row.title = `${mode.label}: ${mode.trips}, ${km(mode.km)}`;

    const icon = modeIcon(mode.icon);

    const label = document.createElement("span");
    label.className = "mode-label";
    label.textContent = mode.label;

    // The share is in the row as text; the bar only repeats it for the eye
    const track = document.createElement("div");
    track.className = "mode-track";
    track.setAttribute("aria-hidden", "true");
    const bar = document.createElement("div");
    bar.className = `mode-fill bg-${mode.isGreen ? "actual" : "baseline"}`;
    bar.style.width = `${mode.trips > 0 ? Math.max(1.5, (mode.trips / max) * 100) : 0}%`;
    track.append(bar);

    const value = document.createElement("span");
    value.className = "mode-value";
    value.textContent = total ? pct(share) : "–";

    row.append(icon, label, track, value);
    list.append(row);
  }
}

function renderRecords(records) {
  const el = document.querySelector("#t-records .records");
  setAll(".min-trips", String(records.minTrips));
  el.replaceChildren();
  if (!records.bestDay) {
    const empty = document.createElement("p");
    empty.className = "tile-text fg-2 mb-0";
    empty.textContent = t("dashboards.commute.records.none", { minTrips: records.minTrips });
    el.append(empty);
    return;
  }
  const day = Temporal.PlainDate.from(records.bestDay.day).toLocaleString(locale, {
    weekday: "short",
    day: "numeric",
    month: "long",
  });
  const best = document.createElement("div");
  best.className = "record";
  best.innerHTML = `<span class="record-value">${pct(records.bestDay.share)}</span>
    <span class="record-text fg-2">${t("dashboards.commute.records.bestDay", { day })}</span>`;

  const streakLabel =
    records.longestStreak === 1
      ? t("dashboards.commute.records.day")
      : t("dashboards.commute.records.days");
  const streak = document.createElement("div");
  streak.className = "record";
  streak.innerHTML = `<span class="record-value">${records.longestStreak}${NBSP}${streakLabel}</span>
    <span class="record-text fg-2">${t("dashboards.commute.records.streak")}</span>`;

  el.append(best, streak);
}

/** The trend chart is replaced on every poll; one ResizeObserver keeps the current one sized. */
let trendChart = null;
let trendObserver = null;

function monthLabel(month, short) {
  return new Intl.DateTimeFormat(locale, { month: short ? "short" : "long" }).format(
    new Date(2000, month - 1, 1),
  );
}

function renderTrend(monthly, prevYearAvg) {
  const container = document.querySelector("#t-trend .trend");
  trendChart?.destroy();
  trendChart = null;
  container.replaceChildren();
  const known = monthly.filter((m) => m.avgGPerKm !== null);
  if (known.length === 0) {
    const empty = document.createElement("p");
    empty.className = "tile-text fg-2 mb-0";
    empty.textContent = t("dashboards.commute.trend.noData");
    container.append(empty);
    return;
  }
  if (!container.clientWidth) {
    return; // not on screen (the reception screen leaves the trend out)
  }

  const xs = monthly.map((m) => m.month);
  const ys = monthly.map((m) => m.avgGPerKm);
  const successColor = themeColor("--bs-success-bg");
  const series = [
    {},
    {
      label: t("dashboards.commute.trend.series"),
      stroke: successColor,
      fill: `color-mix(in oklch, ${successColor} 15%, transparent)`,
      width: 2,
      points: { show: true },
    },
  ];
  const data = [xs, ys];
  if (prevYearAvg !== null) {
    series.push({
      label: t("dashboards.commute.trend.prevSeries"),
      stroke: themeColor("--bs-gray-500"),
      width: 1.5,
      dash: [6, 4],
      points: { show: false },
    });
    data.push(xs.map(() => prevYearAvg));
  }

  // Every month's value on its point; the latest one, the month that is still running, stands out
  const lastKnown = ys.findLastIndex((y) => y !== null);
  const labels = valueLabels((u) =>
    ys.flatMap((y, i) =>
      y === null
        ? []
        : [
            {
              x: u.valToPos(xs[i], "x", true),
              y: u.valToPos(y, "y", true),
              text: formatNumber(y, { maximumFractionDigits: 0 }),
              strong: i === lastKnown,
            },
          ],
    ),
  );

  trendChart = new uPlot(
    {
      ...chartSize(container),
      scales: {
        x: { time: false, range: [0.5, 12.5] },
        // Room above the highest point for its label
        y: {
          range: (_, min, max) => {
            const pad = Math.max((max - min) * 0.2, 5);
            return [Math.max(0, min - pad), max + pad];
          },
        },
      },
      plugins: [labels],
      legend: { show: false },
      axes: [
        themedAxis({
          splits: () => xs,
          values: (_, ticks) => ticks.map((v) => monthLabel(v, true)),
        }),
        themedAxis({
          size: 3,
          label: t("dashboards.commute.trend.yAxis"),
          values: (_, ticks) => ticks.map((v) => formatNumber(v)),
        }),
      ],
      series,
    },
    data,
    container,
  );
  if (!trendObserver) {
    trendObserver = new ResizeObserver(() => trendChart?.setSize(chartSize(container)));
    trendObserver.observe(container);
  }
}

function render(d) {
  const day = Temporal.PlainDate.from(d.date).toLocaleString(locale, {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
  document.getElementById("dash-date").textContent = day;
  setAll(".year", String(d.year));

  renderPanel(
    document.getElementById("p-today"),
    d.today,
    t("dashboards.commute.today.capturedOf", { trips: d.today.trips, staff: d.staff }),
    d.baselineFactorG,
  );
  const todayExtra = document.querySelector("#p-today .extra");
  if (d.today.hidden) {
    document.querySelector("#p-today .avg").innerHTML = t("dashboards.commute.today.hiddenNotice", {
      minTrips: d.minTripsToday,
    });
    todayExtra.textContent = t("dashboards.commute.today.hiddenExtra");
  }

  const year = d.yearTotal;
  renderPanel(
    document.getElementById("p-year"),
    year,
    year.greenShare === null
      ? ""
      : t("dashboards.commute.year.greenShare", { share: pct(year.greenShare) }),
    d.baselineFactorG,
  );
  if (d.today.hidden) {
    const yearExtra = document.querySelector("#p-year .extra");
    const sinceYesterday = t("dashboards.commute.year.sinceYesterday");
    yearExtra.innerHTML = yearExtra.innerHTML
      ? `${yearExtra.innerHTML} · ${sinceYesterday}`
      : sinceYesterday;
  }

  renderModes(d.byMode);

  const distance = document.getElementById("t-distance");
  distance.querySelector(".tile-value").textContent = km(year.km);
  distance.querySelector(".tile-text").innerHTML = compareHtml(d.compare.distance);

  const human = document.getElementById("t-human");
  human.querySelector(".tile-value").textContent = km(d.humanKm);
  human.querySelector(".tile-text").innerHTML = compareHtml(d.compare.human);

  const flights = document.getElementById("t-flights");
  const flightsCompare = d.compare.flights;
  if (flightsCompare) {
    const n = factorText(flightsCompare.factor);
    flights.querySelector(".tile-value").textContent =
      flightsCompare.factor >= 1
        ? `${n}${NBSP}${n === "1" ? t("dashboards.commute.flights.flightSingular") : t("dashboards.commute.flights.flightPlural")}`
        : pct(flightsCompare.factor);
    const prefix = flightsCompare.factor >= 1 ? "" : `${t("dashboards.commute.flights.ofFlight")} `;
    flights.querySelector(".tile-text").textContent =
      `${prefix}${flightsCompare.label} ${t("dashboards.commute.flights.perPerson")}`;
  } else {
    flights.querySelector(".tile-value").textContent = "–";
    flights.querySelector(".tile-text").textContent = t("dashboards.commute.flights.none");
  }

  renderRecords(d.records);

  const prevYearAvg = d.prevYear.avgGPerKm;
  renderTrend(d.monthly, prevYearAvg);
  document.querySelector("#t-trend .prev").textContent =
    prevYearAvg === null
      ? t("dashboards.commute.trend.prevYearUnavailable", { year: d.prevYear.year + 2 })
      : t("dashboards.commute.trend.prevYear", {
          year: d.prevYear.year,
          value: formatNumber(prevYearAvg, { maximumFractionDigits: 0 }),
        });
}

function load() {
  fetch("/api/dashboard/commute")
    .then((response) => response.json())
    .then(render)
    .catch(() => {});
}

load();
setInterval(load, 60 * 1000);
