
import type { TemporalConstraint } from "./types";

interface TemporalParserOptions {
  referenceDate: Date;
  timeZone: string;
}

interface CalendarDate {
  year: number;
  month: number;
  day: number;
}

const WEEKDAYS: Record<string, number> = {
  sunday: 0,
  monday: 1,
  tuesday: 2,
  wednesday: 3,
  thursday: 4,
  friday: 5,
  saturday: 6,
};

const MONTHS: Record<string, number> = {
  january: 1,
  february: 2,
  march: 3,
  april: 4,
  may: 5,
  june: 6,
  july: 7,
  august: 8,
  september: 9,
  october: 10,
  november: 11,
  december: 12,
};

function getCalendarDate(
  date: Date,
  timeZone: string
): CalendarDate {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "numeric",
    day: "numeric",
  }).formatToParts(date);

  const get = (type: string) =>
    Number(parts.find((part) => part.type === type)?.value);

  return {
    year: get("year"),
    month: get("month"),
    day: get("day"),
  };
}

function toDateString(date: CalendarDate): string {
  return [
    date.year,
    String(date.month).padStart(2, "0"),
    String(date.day).padStart(2, "0"),
  ].join("-");
}

function addDays(date: CalendarDate, amount: number): CalendarDate {
  const result = new Date(
    Date.UTC(date.year, date.month - 1, date.day + amount)
  );

  return {
    year: result.getUTCFullYear(),
    month: result.getUTCMonth() + 1,
    day: result.getUTCDate(),
  };
}

function addMonths(
  date: CalendarDate,
  amount: number
): CalendarDate {
  const result = new Date(
    Date.UTC(date.year, date.month - 1 + amount, 1)
  );

  return {
    year: result.getUTCFullYear(),
    month: result.getUTCMonth() + 1,
    day: 1,
  };
}

function dayOfWeek(date: CalendarDate): number {
  return new Date(
    Date.UTC(date.year, date.month - 1, date.day)
  ).getUTCDay();
}

function createConstraint(
  start: CalendarDate,
  end: CalendarDate,
  originalExpression: string
): TemporalConstraint {
  return {
    startDate: toDateString(start),
    endDate: toDateString(end),
    originalExpression,
  };
}

function parseExplicitDate(
  query: string,
  reference: CalendarDate
): CalendarDate | null {
  const normalized = query.toLowerCase();

  const match = normalized.match(
    /\b(\d{1,2})\s+(january|february|march|april|may|june|july|august|september|october|november|december)(?:\s+(\d{4}))?\b/
  );

  const reverseMatch = normalized.match(
    /\b(january|february|march|april|may|june|july|august|september|october|november|december)\s+(\d{1,2})(?:,?\s+(\d{4}))?\b/
  );

  const selected = match ?? reverseMatch;

  if (!selected) return null;

  const day = Number(match ? selected[1] : selected[2]);
  const month = MONTHS[match ? selected[2] : selected[1]];
  const suppliedYear = match ? selected[3] : selected[3];

  let year = suppliedYear
    ? Number(suppliedYear)
    : reference.year;

  const candidate = { year, month, day };

  const isValid =
    day >= 1 &&
    day <= new Date(Date.UTC(year, month, 0)).getUTCDate();

  if (!isValid) return null;

  // Without a year, interpret the date as its most recent occurrence.
  if (!suppliedYear) {
    const candidateIsFuture =
      toDateString(candidate) > toDateString(reference);

    if (candidateIsFuture) year -= 1;
  }

  return { year, month, day };
}

export function parseTemporalConstraint(
  query: string,
  options: TemporalParserOptions
): TemporalConstraint | null {
  const normalized = query.toLowerCase().trim();
  const today = getCalendarDate(
    options.referenceDate,
    options.timeZone
  );

  if (/\btoday\b/.test(normalized)) {
    return createConstraint(
      today,
      addDays(today, 1),
      "today"
    );
  }

  if (/\byesterday\b/.test(normalized)) {
    const yesterday = addDays(today, -1);

    return createConstraint(
      yesterday,
      today,
      "yesterday"
    );
  }

  if (/\blast week\b/.test(normalized)) {
    const mondayOffset = (dayOfWeek(today) + 6) % 7;
    const thisWeekStart = addDays(today, -mondayOffset);
    const lastWeekStart = addDays(thisWeekStart, -7);

    return createConstraint(
      lastWeekStart,
      thisWeekStart,
      "last week"
    );
  }

  if (/\blast month\b/.test(normalized)) {
    const thisMonthStart = {
      year: today.year,
      month: today.month,
      day: 1,
    };

    return createConstraint(
      addMonths(thisMonthStart, -1),
      thisMonthStart,
      "last month"
    );
  }

  const weekdayMatch = normalized.match(
    /\blast\s+(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/
  );

  if (weekdayMatch) {
    const targetDay = WEEKDAYS[weekdayMatch[1]];
    const difference = (dayOfWeek(today) - targetDay + 7) % 7 || 7;
    const targetDate = addDays(today, -difference);

    return createConstraint(
      targetDate,
      addDays(targetDate, 1),
      weekdayMatch[0]
    );
  }

  const bareWeekdayMatch = normalized.match(
    /\b(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/
  );

  if (bareWeekdayMatch) {
    const targetDay = WEEKDAYS[bareWeekdayMatch[1]];
    const difference = (dayOfWeek(today) - targetDay + 7) % 7;
    const targetDate = addDays(today, -difference);

    return createConstraint(
      targetDate,
      addDays(targetDate, 1),
      bareWeekdayMatch[0]
    );
  }

  const explicitDate = parseExplicitDate(normalized, today);

  if (explicitDate) {
    return createConstraint(
      explicitDate,
      addDays(explicitDate, 1),
      normalized
    );
  }

  return null;
}
