/** A file size people can read: "820 KB", "1.4 MB". */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} bytes`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * A suggested short code from an organization's name: its initials
 * ("Nepal Water Supply Corporation" → "NWSC"), or the first letters of a
 * one-word name.
 */
export function suggestCode(name: string): string {
  const words = name
    .toUpperCase()
    .replace(/[^A-Z0-9 ]/g, ' ')
    .split(/\s+/)
    .filter((w) => w && !['OF', 'AND', 'THE', 'PVT', 'LTD'].includes(w));
  const code = words.length > 1 ? words.map((w) => w[0]).join('') : (words[0] ?? '').slice(0, 6);
  return code.slice(0, 12);
}
