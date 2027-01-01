export type JsonSnapshot = Record<string, unknown>;

/** Dates become ISO strings; undefined values are dropped. */
function normalize(value: unknown): unknown {
  return value instanceof Date ? value.toISOString() : value;
}

/** Copies only the listed fields, so sensitive columns can never leak into the log. */
export function snapshot<T extends object, K extends keyof T & string>(
  record: T,
  fields: readonly K[],
): JsonSnapshot {
  const result: JsonSnapshot = {};
  for (const field of fields) {
    const value = normalize(record[field]);
    if (value !== undefined) result[field] = value;
  }
  return result;
}

/**
 * The listed fields that differ between two versions of a record, as
 * before/after snapshots. Returns null when nothing changed.
 */
export function diff<K extends string>(
  before: { readonly [P in K]?: unknown },
  after: { readonly [P in K]?: unknown },
  fields: readonly K[],
): { before: JsonSnapshot; after: JsonSnapshot } | null {
  const changedBefore: JsonSnapshot = {};
  const changedAfter: JsonSnapshot = {};

  for (const field of fields) {
    const a = normalize(before[field]);
    const b = normalize(after[field]);
    if (a !== b) {
      changedBefore[field] = a ?? null;
      changedAfter[field] = b ?? null;
    }
  }

  return Object.keys(changedAfter).length > 0
    ? { before: changedBefore, after: changedAfter }
    : null;
}
