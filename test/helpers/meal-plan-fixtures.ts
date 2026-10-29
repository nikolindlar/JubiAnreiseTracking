import ExcelJS from "exceljs";

/**
 * Replicas of the housekeeping monthly plan, built with exceljs the same way
 * tests/test_essensplan.py builds them with openpyxl: days in row 1, weekdays
 * in row 2, row labels in column A from row 3.
 */

const WEEKDAYS = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];
export const NEW_ROWS = [
  "Anreise",
  "Abreise",
  "Frühstück",
  "Mittagessen",
  "Lunch",
  "Kaffee",
  "Kuchen",
  "Abendessen",
  "Brotzeit",
];

/** "Label:day" → cell value */
export type SheetValues = Record<string, string | number>;

export interface FillOptions {
  weekdayShift?: number;
  dayCount?: number;
  labels?: readonly string[];
  firstRow?: number;
}

function fillSheet(
  sheet: ExcelJS.Worksheet,
  year: number,
  month: number,
  values: SheetValues,
  { weekdayShift = 0, dayCount, labels = NEW_ROWS, firstRow = 1 }: FillOptions = {},
): void {
  const days = dayCount ?? Temporal.PlainYearMonth.from({ year, month }).daysInMonth;
  for (let day = 1; day <= days; day++) {
    const weekday = Temporal.PlainDate.from({ year, month, day }).dayOfWeek - 1;
    sheet.getCell(firstRow, day + 1).value = day;
    sheet.getCell(firstRow + 1, day + 1).value = WEEKDAYS[(weekday + weekdayShift) % 7] ?? "";
  }
  labels.forEach((label, index) => {
    sheet.getCell(firstRow + 2 + index, 1).value = label;
  });
  for (const [key, value] of Object.entries(values)) {
    const [label = "", day = ""] = key.split(":");
    sheet.getCell(firstRow + 2 + labels.indexOf(label), Number(day) + 1).value = value;
  }
}

async function save(workbook: ExcelJS.Workbook): Promise<Buffer> {
  return Buffer.from(await workbook.xlsx.writeBuffer());
}

export interface SheetSpec {
  title: string;
  year: number;
  month: number;
  values?: SheetValues;
  options?: FillOptions;
  state?: ExcelJS.WorksheetState;
}

/** The current template: one sheet per month. */
export async function makeNew(sheets: readonly SheetSpec[]): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  for (const spec of sheets) {
    const sheet = workbook.addWorksheet(spec.title, spec.state ? { state: spec.state } : {});
    fillSheet(sheet, spec.year, spec.month, spec.values ?? {}, spec.options);
  }
  return save(workbook);
}

/** The older template "Dienstplan Hauswirtschaft" with Monat/Jahr fields and no Lunch row (November 2026). */
export async function makeOld(values: SheetValues = {}, weekdayShift = 0): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Tabelle1");
  sheet.getCell("A1").value = "Dienstplan Hauswirtschaft";
  sheet.getCell("G1").value = "Monat:";
  sheet.getCell("J1").value = "November";
  sheet.getCell("W1").value = "Jahr:";
  sheet.getCell("Y1").value = 2026;
  const labels = ["Abreise", "Frühstück", "Mittagesssen", "Abendessen"];
  fillSheet(sheet, 2026, 11, {}, { weekdayShift, labels: [], firstRow: 3 });
  labels.forEach((label, index) => {
    sheet.getCell(6 + index, 1).value = label;
  });
  for (const [key, value] of Object.entries(values)) {
    const [label = "", day = ""] = key.split(":");
    sheet.getCell(6 + labels.indexOf(label), Number(day) + 1).value = value;
  }
  return save(workbook);
}

export const OCTOBER: SheetValues = {
  "Anreise:1": 16,
  "Frühstück:1": 42,
  "Lunch:1": 42,
  "Abendessen:1": 58,
  "Abreise:2": 33,
  "Frühstück:2": 64,
  "Lunch:2": 64,
  "Kaffee:2": 6,
  "Kuchen:2": 6,
  "Abendessen:2": 45,
  "Frühstück:8": 81,
  "Mittagessen:8": 10,
  "Lunch:8": 81,
  "Brotzeit:8": 20,
  "Abendessen:8": 81,
};

export const SEPTEMBER: SheetValues = { "Frühstück:30": 43, "Lunch:30": 70, "Abendessen:30": 42 };

/** tests/test_essensplan.py's new_file(): October and September 2026, plus optional extra sheets. */
export function newFile(extra: readonly SheetSpec[] = []): Promise<Buffer> {
  return makeNew([
    { title: "Hauswirtschaftsplan Okt", year: 2026, month: 10, values: OCTOBER },
    { title: "Hauswirtschaftsplan Sep", year: 2026, month: 9, values: SEPTEMBER },
    ...extra,
  ]);
}

/** A multipart/form-data body with the CSRF token and one file field "plan". */
export function multipartUpload(
  file: Buffer | undefined,
  fields: Record<string, string>,
  filename = "Hauswirtschaftsmonatsplan.xlsx",
): { payload: Buffer; headers: Record<string, string> } {
  const boundary = "----anreiseTestBoundary";
  const parts: Buffer[] = [];
  for (const [name, value] of Object.entries(fields)) {
    parts.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`,
      ),
    );
  }
  if (file) {
    parts.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="plan"; filename="${filename}"\r\n` +
          "Content-Type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet\r\n\r\n",
      ),
      file,
      Buffer.from("\r\n"),
    );
  }
  parts.push(Buffer.from(`--${boundary}--\r\n`));
  return {
    payload: Buffer.concat(parts),
    headers: { "content-type": `multipart/form-data; boundary=${boundary}` },
  };
}
