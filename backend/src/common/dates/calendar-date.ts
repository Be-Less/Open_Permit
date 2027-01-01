import { registerDecorator, ValidationOptions } from 'class-validator';

/**
 * Calendar dates ("YYYY-MM-DD") have no time zone. They are stored in
 * PostgreSQL `date` columns, which Prisma exposes as a JS Date at UTC
 * midnight; these helpers convert at the edges so a date never shifts by a
 * day because of the server's or client's time zone.
 */
const CALENDAR_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isCalendarDate(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const match = CALENDAR_DATE.exec(value);
  if (!match) return false;
  const [year, month, day] = match.slice(1).map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  // Rejects impossible dates such as 2027-02-30 (which Date would roll over).
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

/** "2027-01-05" -> Date at 2027-01-05T00:00:00Z (for Prisma @db.Date). */
export function toDbDate(value: string): Date {
  return new Date(`${value}T00:00:00.000Z`);
}

/** Date from a @db.Date column -> "2027-01-05". */
export function fromDbDate(value: Date): string {
  return value.toISOString().slice(0, 10);
}

export function IsCalendarDate(options?: ValidationOptions): PropertyDecorator {
  return (target, propertyKey) => {
    registerDecorator({
      name: 'isCalendarDate',
      target: target.constructor,
      propertyName: propertyKey as string,
      options,
      validator: {
        validate: isCalendarDate,
        defaultMessage: (args) =>
          `${args?.property ?? 'value'} must be a valid date in YYYY-MM-DD format`,
      },
    });
  };
}
