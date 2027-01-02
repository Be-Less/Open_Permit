/** Today's date in the user's time zone, as YYYY-MM-DD. */
export function todayIso(): string {
  return new Date().toLocaleDateString('en-CA');
}

const dayNumber = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  return Date.UTC(y, m - 1, d) / 86_400_000;
};

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/**
 * Where a piece of work is in its schedule, in plain words: "Starts in 5 days",
 * "3 days left", "Ended yesterday".
 */
export function scheduleNote(startDate: string, endDate: string, today: string = todayIso()): string {
  const now = dayNumber(today);
  const start = dayNumber(startDate);
  const end = dayNumber(endDate);
  if (now < start) {
    const days = start - now;
    return days === 1 ? 'Starts tomorrow' : `Starts in ${plural(days, 'day')}`;
  }
  if (now <= end) {
    if (start === now) return 'Starts today';
    const left = end - now;
    return left === 0 ? 'Ends today' : `${plural(left, 'day')} left`;
  }
  const ago = now - end;
  return ago === 1 ? 'Ended yesterday' : `Ended ${plural(ago, 'day')} ago`;
}
