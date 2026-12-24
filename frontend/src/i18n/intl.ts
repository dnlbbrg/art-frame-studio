/**
 * Intl formatters, made once per locale and options. Building one costs about 45 µs (a date
 * formatter), and a page formats hundreds of times: a frame's next change, every ticket, every
 * weekday of a month. The formatters hold no state, so sharing them is safe.
 */
const made = new Map<string, unknown>();

function shared<T>(kind: string, locales: string | string[], options: object | undefined, make: () => T): T {
  const key = `${kind}|${locales}|${options ? JSON.stringify(options) : ""}`;
  let formatter = made.get(key) as T | undefined;
  if (!formatter) {
    formatter = make();
    made.set(key, formatter);
  }
  return formatter;
}

let homeZone: string | undefined;

/** Home Assistant's time zone (the bootstrap's `time_zone`); one the browser does not know, like none at all, leaves its own. */
export function setTimeZone(zone: string | undefined): void {
  try {
    if (zone) new Intl.DateTimeFormat("en", { timeZone: zone });
    homeZone = zone || undefined;
  } catch {
    homeZone = undefined;
  }
}

/** A date formatter that reads instants in Home Assistant's time zone; a date without a moment (a weekday, a day of the calendar) passes "UTC". */
export const dateFormat = (locales: string | string[], options?: Intl.DateTimeFormatOptions): Intl.DateTimeFormat => {
  const zoned = { ...options, timeZone: options?.timeZone ?? homeZone };
  return shared("date", locales, zoned, () => new Intl.DateTimeFormat(locales, zoned));
};

export const numberFormat = (locales: string | string[], options?: Intl.NumberFormatOptions): Intl.NumberFormat => shared("number", locales, options, () => new Intl.NumberFormat(locales, options));

export const pluralRules = (locales: string | string[], options?: Intl.PluralRulesOptions): Intl.PluralRules => shared("plural", locales, options, () => new Intl.PluralRules(locales, options));

export const listFormat = (locales: string | string[], options?: Intl.ListFormatOptions): Intl.ListFormat => shared("list", locales, options, () => new Intl.ListFormat(locales, options));
