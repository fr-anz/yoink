import { expect, test } from "bun:test";

import { SearchIndex } from ".";
import type { SavedItem } from "../../types/vault";

/** Small deterministic PRNG (mulberry32) so the corpus and timings are reproducible. */
function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 5,000 items with a Zipf-like 4,000-word vocabulary, roughly like real saved posts and links. */
function corpus(count: number): { items: SavedItem[]; vocab: string[] } {
  const rand = rng(42);
  const syllables = [
    "ka",
    "lo",
    "mi",
    "ne",
    "ru",
    "to",
    "sa",
    "vi",
    "de",
    "po",
    "an",
    "er",
    "is",
    "ul",
    "ox",
  ];
  const vocab = Array.from({ length: 4000 }, () =>
    Array.from(
      { length: 2 + Math.floor(rand() * 3) },
      () => syllables[Math.floor(rand() * syllables.length)],
    ).join(""),
  );
  const word = () => vocab[Math.floor(vocab.length * rand() ** 3)]!;
  const words = (n: number) => Array.from({ length: n }, word).join(" ");
  const items = Array.from({ length: count }, (_, i): SavedItem => ({
    id: String(i),
    type: i % 3 === 0 ? "image" : i % 3 === 1 ? "post" : "link",
    title: words(8),
    userNotes: i % 5 ? undefined : words(15),
    postMeta:
      i % 3 === 1 ? { platform: "x", bodyText: words(50), attachmentHashes: [] } : undefined,
    url: `https://site${i % 80}.com/${words(3).replaceAll(" ", "-")}`,
    domain: `site${i % 80}.com`,
    categoryIds: [],
    isPinned: false,
    deletedAt: null,
    createdAt: i,
    updatedAt: i,
  }));
  return { items, vocab };
}

const median = (xs: number[]) => xs.toSorted((a, b) => a - b)[Math.floor(xs.length / 2)]!;

function timeQuery(index: SearchIndex, q: string, runs = 7) {
  index.search(q); // warm up
  return median(
    Array.from({ length: runs }, () => {
      const t = performance.now();
      index.search(q);
      return performance.now() - t;
    }),
  );
}

// NFR: local search under 30 ms. Very short prefixes that match nearly every
// item ("k") are excluded: they are not a realistic filter and are slower by design.
test("search over 5,000 items answers realistic queries in under 30 ms", () => {
  const { items, vocab } = corpus(5000);
  const index = SearchIndex.empty();
  index.sync(items);
  expect(index.size).toBe(5000);

  const queries = [
    vocab[3]!,
    vocab[250]!.slice(0, 3),
    `${vocab[10]} ${vocab[400]}`,
    `${vocab[7]!.slice(0, -1)}x`, // one typo
    "site42",
    vocab[1999]!,
  ];
  const timings = Object.fromEntries(queries.map((q) => [q, timeQuery(index, q)]));
  for (const [q, ms] of Object.entries(timings))
    expect({ q, ms: ms < 30 }).toEqual({ q, ms: true });

  // An incremental edit is a cheap diff, not a rebuild.
  const edited = items.slice();
  edited[123] = { ...items[123]!, title: "zzunique", updatedAt: 9e9 };
  const t = performance.now();
  expect(index.sync(edited)).toBe(true);
  expect(performance.now() - t).toBeLessThan(30);
  expect([...index.search("zzunique").keys()]).toEqual(["123"]);
});
