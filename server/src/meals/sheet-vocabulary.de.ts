import type { MealPlanField } from './meal-fields.js';

/**
 * The words the housekeeping Excel template uses. These are an input format
 * (what the file says), not UI text, so they are not translated: another
 * template language would be a second vocabulary next to this one.
 */
export interface SheetVocabulary {
  /** Lower-case month name or abbreviation → month number 1–12. */
  readonly months: ReadonlyMap<string, number>;
  /** Weekday abbreviations as two lower-case letters, Monday first (Temporal dayOfWeek - 1). */
  readonly weekdays: readonly string[];
  /** Start of the row label in column A (lower case) → field. The first matching prefix wins. */
  readonly rowLabels: readonly (readonly [prefix: string, field: MealPlanField])[];
  /** The label of the "Monat:" field, lower case without the colon. */
  readonly monthLabel: string;
  /** The label of the "Jahr:" field, lower case without the colon. */
  readonly yearLabel: string;
  /** Letters that make up a word in a sheet title, for finding a month name in it. */
  readonly wordPattern: RegExp;
}

const MONTH_NAMES = [
  'januar',
  'februar',
  'märz',
  'april',
  'mai',
  'juni',
  'juli',
  'august',
  'september',
  'oktober',
  'november',
  'dezember',
];

/** anreise/essensplan.py's MONTHS, WEEKDAYS and LABELS. */
export const GERMAN_SHEET_VOCABULARY: SheetVocabulary = {
  months: new Map<string, number>([
    ...MONTH_NAMES.map((name, index): [string, number] => [name, index + 1]),
    ['jänner', 1],
    ['maerz', 3],
    ['jan', 1],
    ['feb', 2],
    ['mär', 3],
    ['mar', 3],
    ['apr', 4],
    ['jun', 6],
    ['jul', 7],
    ['aug', 8],
    ['sep', 9],
    ['sept', 9],
    ['okt', 10],
    ['nov', 11],
    ['dez', 12],
  ]),
  weekdays: ['mo', 'di', 'mi', 'do', 'fr', 'sa', 'so'],
  rowLabels: [
    ['anreise', 'arrivals'],
    ['abreise', 'departures'],
    ['frühstück', 'breakfast'],
    ['fruehstueck', 'breakfast'],
    ['mittag', 'lunch'],
    ['lunch', 'packs'],
    ['kaffee', 'coffee'],
    ['kuchen', 'cake'],
    ['abend', 'dinner'],
    ['brotzeit', 'snack'],
  ],
  monthLabel: 'monat',
  yearLabel: 'jahr',
  wordPattern: /[a-zäöü]+/g,
};
