import { createTranslator, formatNumber, locale } from "./i18n.js";
import { renderSaving } from "./saving-bar.js";

const t = createTranslator();

const MEALS = ["breakfast", "lunch", "packs", "coffee", "cake", "dinner", "snack"];

function escapeHtml(value) {
  return String(value).replace(
    /[&<>"]/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c],
  );
}

function whole(value) {
  return formatNumber(value, { maximumFractionDigits: 0 });
}

function mass(kg) {
  if (Math.abs(kg) >= 1000) {
    return t("dashboards.meals.units.t", {
      value: formatNumber(kg / 1000, { maximumFractionDigits: 1 }),
    });
  }
  const digits = Math.abs(kg) < 10 ? 1 : 0;
  return t("dashboards.meals.units.kg", {
    value: formatNumber(kg, { maximumFractionDigits: digits }),
  });
}

function setAll(selector, text) {
  for (const el of document.querySelectorAll(selector)) {
    el.textContent = text;
  }
}

function todayHtml(today) {
  if (!today) {
    return t("dashboards.meals.main.noGuestsToday");
  }
  if (today.estimated) {
    return t("dashboards.meals.main.estimatedToday", { guests: whole(today.breakfast) });
  }
  const items = MEALS.filter((meal) => today[meal]).map((meal) =>
    t("dashboards.meals.main.todayItem", {
      count: whole(today[meal]),
      meal: t(`mealPlan.fields.${meal}`),
    }),
  );
  return `${t("dashboards.meals.main.todayPrefix")} ${items.join(" · ")}`;
}

function renderFlights(comparison) {
  const tile = document.getElementById("n-flights");
  const value = tile.querySelector(".tile-value");
  const text = tile.querySelector(".tile-text");
  if (!comparison) {
    value.textContent = "–";
    text.textContent = t("dashboards.meals.flights.none");
    return;
  }
  const count = formatNumber(comparison.factor, {
    maximumFractionDigits: comparison.factor < 10 ? 1 : 0,
  });
  const perPerson = t("dashboards.meals.flights.perPerson", {
    label: escapeHtml(comparison.label),
  });
  if (comparison.factor >= 1) {
    value.textContent =
      count === "1"
        ? t("dashboards.meals.flights.flightSingular", { count })
        : t("dashboards.meals.flights.flightPlural", { count });
    text.innerHTML = perPerson;
  } else {
    value.textContent = t("dashboards.meals.units.percent", {
      value: whole(comparison.factor * 100),
    });
    text.innerHTML = `${t("dashboards.meals.flights.ofFlight")} ${perPerson}`;
  }
}

function renderFootnote(d) {
  const months = d.plannedMonths
    .map((month) =>
      Temporal.PlainDate.from({ year: d.year, month, day: 1 }).toLocaleString(locale, {
        month: "short",
      }),
    )
    .join(", ");
  document.getElementById("f-source").textContent = !months
    ? t("dashboards.meals.footnote.estimatedOnly")
    : d.plannedMonths.length < 12
      ? t("dashboards.meals.footnote.plannedPartly", { months })
      : t("dashboards.meals.footnote.planned", { months });
  const w = d.weights;
  const weights = t("dashboards.meals.footnote.weights", {
    breakfast: whole(w.breakfast),
    lunch: whole(w.lunch),
    packs: whole(w.packs),
    dinner: whole(w.dinner),
    snack: whole(w.snack),
    coffee: whole(w.coffee),
    cake: whole(w.cake),
  });
  document.getElementById("f-method").textContent = t("dashboards.meals.footnote.method", {
    veg: formatNumber(d.vegKgPerDay, { maximumFractionDigits: 2 }),
    mixed: formatNumber(d.mixedKgPerDay, { maximumFractionDigits: 2 }),
    weights,
  });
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
  setAll(".year", String(d.year));

  const saved = mass(Math.max(d.savedKg, 0));
  document.getElementById("n-saved").textContent = d.savedKg > 0 ? saved : "–";
  renderSaving(document.getElementById("n-saving"), {
    emitted: d.vegKg,
    baseline: d.mixedKg,
    emittedHtml: t("dashboards.meals.saving.emitted", { mass: mass(d.vegKg) }),
    baselineHtml: t("dashboards.meals.saving.baseline", { mass: mass(d.mixedKg) }),
    label: t("dashboards.meals.saving.label", {
      emitted: mass(d.vegKg),
      saved,
      baseline: mass(d.mixedKg),
    }),
  });
  document.getElementById("n-count").innerHTML = t("dashboards.meals.main.mealCount", {
    count: whole(d.mealCountToDate),
  });
  document.getElementById("n-today").innerHTML = todayHtml(d.today);

  renderFlights(d.compare);

  const organic = document.getElementById("n-organic");
  organic.hidden = !(d.organicShare > 0);
  organic.querySelector(".tile-value").textContent = t("dashboards.meals.units.percent", {
    value: whole(d.organicShare),
  });

  const projection = document.getElementById("n-year");
  projection.querySelector(".tile-value").textContent = whole(d.yearMealCount);
  projection.querySelector(".tile-text").innerHTML = t("dashboards.meals.projection.text", {
    mass: mass(d.yearSavedKg),
  });

  renderFootnote(d);
}

function load() {
  fetch("/api/dashboard/meals")
    .then((res) => (res.ok ? res.json() : Promise.reject(new Error(String(res.status)))))
    .then(render)
    .catch(() => {
      // Keep the last rendering; the next poll retries
    });
}

load();
setInterval(load, 10 * 60 * 1000);
