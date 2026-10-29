import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";

import { I18nService } from "../src/i18n/i18n.service.js";
import { asCount, summarize } from "../src/meals/meal-fields.js";
import {
  translatePlanErrors,
  translatePlanNote,
  translatePlanWarning,
} from "../src/meals/meal-plan-messages.js";
import {
  columnName,
  type ParsedPlan,
  parseMealPlan,
  PlanError,
  type PlanErrorMessage,
  type SheetResult,
} from "../src/meals/meal-plan-parser.js";
import { makeNew, makeOld, newFile } from "./helpers/meal-plan-fixtures.js";

const TODAY = Temporal.PlainDate.from("2026-10-08");
const translator = new I18nService().translator("de");

function plan(result: SheetResult | undefined): ParsedPlan {
  if (!result || !("plan" in result)) {
    throw new Error(`expected a plan, got ${JSON.stringify(result)}`);
  }
  return result.plan;
}

function errorText(result: SheetResult | undefined): string {
  if (!result || !("errors" in result)) {
    throw new Error(`expected errors, got ${JSON.stringify(result)}`);
  }
  return translatePlanErrors(translator, result.errors);
}

async function parseError(data: Uint8Array): Promise<readonly PlanErrorMessage[]> {
  try {
    await parseMealPlan(data, TODAY);
  } catch (error) {
    if (error instanceof PlanError) {
      return error.messages;
    }
    throw error;
  }
  throw new Error("expected a PlanError");
}

// Ports of tests/test_essensplan.py (parser part)
describe("meal plan parser", () => {
  it("reads the new template with several sheets", async () => {
    const results = await parseMealPlan(await newFile(), TODAY);
    expect(results.map((result) => plan(result).month.toString())).toEqual(["2026-10", "2026-09"]);
    const october = plan(results[0]);
    expect(october.days).toHaveLength(31);
    expect(october.warnings).toEqual([]);
    expect(october.days[1]).toEqual({
      day: Temporal.PlainDate.from("2026-10-02"),
      arrivals: 0,
      departures: 33,
      breakfast: 64,
      lunch: 0,
      packs: 64,
      coffee: 6,
      cake: 6,
      dinner: 45,
      snack: 0,
    });
    expect(october.days[7]?.snack).toBe(20);
    expect(october.days[7]?.packs).toBe(81);
    expect(summarize(october.days).meals).toBe(
      42 + 42 + 58 + 64 + 64 + 6 + 6 + 45 + 81 + 10 + 81 + 20 + 81,
    );
    // Lunch row given explicitly, not breakfast − lunch
    expect(plan(results[1]).days[29]?.packs).toBe(70);
  });

  it("takes the year from the weekdays, or from the sheet name (checked against the weekdays)", async () => {
    let results = await parseMealPlan(
      await makeNew([{ title: "Plan Okt", year: 2027, month: 10 }]),
      TODAY,
    );
    const october = plan(results[0]);
    expect(october.month.toString()).toBe("2027-10");
    expect(translatePlanWarning(translator, october.warnings[0]!)).toContain(
      "nicht für das laufende Jahr 2026",
    );
    expect(october.notes.map((note) => translatePlanNote(translator, note))).toEqual([
      "Jahr 2027 aus den Wochentagen bestimmt.",
    ]);

    results = await parseMealPlan(
      await makeNew([{ title: "Plan Okt 2025", year: 2026, month: 10 }]),
      TODAY,
    );
    expect(errorText(results[0])).toContain("Wochentag passt nicht");
  });

  it("still supports the older template (Monat/Jahr fields, no Lunch row)", async () => {
    let results = await parseMealPlan(
      await makeOld({ "Frühstück:6": 43, "Mittagesssen:6": 13, "Abendessen:6": 43 }),
      TODAY,
    );
    const november = plan(results[0]);
    expect(november.month.toString()).toBe("2026-11");
    expect(november.days[5]?.packs).toBe(30);
    expect(november.days[5]?.coffee).toBe(0);
    expect(translatePlanNote(translator, november.notes[0]!)).toContain("Frühstück − Mittagessen");

    results = await parseMealPlan(await makeOld({}, 1), TODAY);
    expect(errorText(results[0])).toContain("Wochentag passt nicht");
  });

  it.each([
    ["Plan Okt", { weekdayShift: 3 }, "Jahr nicht erkannt"],
    ["Plan", {}, "Monat nicht erkannt"],
    ["Plan Okt", { labels: ["Frühstück", "Abendessen"] }, "Mittagessen“ nicht gefunden"],
    ["Plan Okt", { dayCount: 30 }, "fehlen die Tage 31"],
  ])("reports sheet errors (%s, %j)", async (title, options, message) => {
    const results = await parseMealPlan(
      await makeNew([{ title, year: 2026, month: 10, options }]),
      TODAY,
    );
    expect(errorText(results[0])).toContain(message);
  });

  it("reports invalid cells with their address and duplicate months", async () => {
    let results = await parseMealPlan(
      await makeNew([{ title: "Okt", year: 2026, month: 10, values: { "Kaffee:3": "viele" } }]),
      TODAY,
    );
    expect(errorText(results[0])).toContain("Kaffee am 3. (Zelle D8)");

    results = await parseMealPlan(
      await makeNew([
        { title: "Okt", year: 2026, month: 10 },
        { title: "Oktober", year: 2026, month: 10 },
      ]),
      TODAY,
    );
    expect(results.map((result) => errorText(result))).toEqual([
      "Der Monat kommt in mehreren Blättern vor.",
      "Der Monat kommt in mehreren Blättern vor.",
    ]);
  });

  it("rejects files that are not Excel or have no plan sheet", async () => {
    expect(translatePlanErrors(translator, await parseError(Buffer.from("kein excel")))).toContain(
      "keine lesbare Excel",
    );
    const workbook = new ExcelJS.Workbook();
    workbook.addWorksheet("Notizen").getCell("A1").value = "Notizen";
    const notes = Buffer.from(await workbook.xlsx.writeBuffer());
    expect(translatePlanErrors(translator, await parseError(notes))).toContain("Kein Blatt");
  });
});

describe("meal plan parser: exceljs specifics", () => {
  it("skips hidden sheets", async () => {
    const results = await parseMealPlan(
      await makeNew([
        { title: "Plan Okt", year: 2026, month: 10 },
        { title: "Plan Sep", year: 2026, month: 9, state: "hidden" },
      ]),
      TODAY,
    );
    expect(results.map((result) => plan(result).month.toString())).toEqual(["2026-10"]);
  });

  it("reads formula results, and merged cells only at their top-left cell", async () => {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet("Plan Okt");
    const labels = ["Frühstück", "Mittagessen", "Abendessen"];
    for (let day = 1; day <= 31; day++) {
      sheet.getCell(1, day + 1).value = day;
    }
    labels.forEach((label, index) => {
      sheet.getCell(3 + index, 1).value = label;
    });
    // Breakfast on day 1 merged over day 2: counts once (openpyxl reads None in the merged-over cell)
    sheet.getCell("B3").value = 5;
    sheet.mergeCells("B3:C3");
    sheet.getCell("D3").value = { formula: "D4+D5", result: 12 };
    const results = await parseMealPlan(
      Buffer.from(await workbook.xlsx.writeBuffer()),
      Temporal.PlainDate.from("2026-10-08"),
    );
    // No weekday row and no year: not importable, but only for that reason
    expect(errorText(results[0])).toContain("Jahr nicht erkannt");

    workbook.getWorksheet("Plan Okt")!.name = "Plan Okt 2026";
    const october = plan(
      (await parseMealPlan(Buffer.from(await workbook.xlsx.writeBuffer()), TODAY))[0],
    );
    expect(october.days.slice(0, 3).map((day) => day.breakfast)).toEqual([5, 0, 12]);
  });
});

describe("meal plan helpers", () => {
  it("parses counts like anreise/essensplan.py as_int", () => {
    expect(asCount(null)).toBe(0);
    expect(asCount("  ")).toBe(0);
    expect(asCount("12")).toBe(12);
    expect(asCount("12,0")).toBe(12);
    expect(asCount(12)).toBe(12);
    expect(asCount(1.5)).toBeNull();
    expect(asCount(-1)).toBeNull();
    expect(asCount("zehn")).toBeNull();
    expect(asCount("0x10")).toBeNull();
    expect(asCount(true)).toBeNull();
    expect(asCount(100_001)).toBeNull();
  });

  it("names spreadsheet columns", () => {
    expect([0, 3, 25, 26, 27, 51, 52].map(columnName)).toEqual([
      "A",
      "D",
      "Z",
      "AA",
      "AB",
      "AZ",
      "BA",
    ]);
  });
});
