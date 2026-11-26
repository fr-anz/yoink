/**
 * Map over `items` with at most `limit` calls in flight; results keep input order.
 * Use for I/O on large blobs, where an unbounded `Promise.all` would hold every file in memory.
 */
export function mapLimit<T, R>(
  items: readonly T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results = Array.from<R>({ length: items.length });
  let next = 0;
  const worker = async (): Promise<void> => {
    const i = next++;
    if (i >= items.length) return;
    results[i] = await fn(items[i]!, i);
    return worker();
  };
  const workers = Array.from({ length: Math.min(Math.max(1, limit), items.length) }, worker);
  return Promise.all(workers).then(() => results);
}
