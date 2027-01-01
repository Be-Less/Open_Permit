/** Whether the runtime knows this IANA time zone (e.g. "Asia/Kathmandu"). */
export function isValidTimeZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone });
    return true;
  } catch {
    return false;
  }
}

/**
 * The calendar date ("YYYY-MM-DD") of an instant in a time zone. At
 * 20:00 UTC on 1 January it is already 2 January in Kathmandu (UTC+5:45).
 */
export function calendarDateIn(instant: Date, timeZone: string): string {
  // en-CA formats as YYYY-MM-DD.
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(instant);
}
