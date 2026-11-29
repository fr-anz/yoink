import { expect, test } from "bun:test";

import { describeResult, summarizeResults } from "./labels";
import type { SavedItem } from "../types/vault";

const item = { type: "image" } as SavedItem;

test("describeResult covers saved, duplicate and error", () => {
  expect(describeResult({ status: "saved", item })).toBe("Saved to Images");
  expect(describeResult({ status: "saved", item }, "UI Inspo")).toBe("Saved to Images · UI Inspo");
  expect(describeResult({ status: "duplicate", item })).toBe("Already saved in Images");
  expect(describeResult({ status: "error", error: "Image is empty" })).toBe(
    "Couldn't save: Image is empty",
  );
});

test("summarizeResults offers undo for a single save and counts batches", () => {
  const saved = { status: "saved" as const, item: { ...item, id: "a" } };
  expect(summarizeResults([saved])).toEqual({
    text: "Saved to Images",
    tone: "ok",
    undoItemId: "a",
  });
  expect(
    summarizeResults([
      saved,
      saved,
      { status: "duplicate", item },
      { status: "error", error: "x" },
    ]),
  ).toEqual({ text: "Saved 2 items · 1 already saved · 1 failed", tone: "error" });
});

test("describeResult lists the drop target and auto-matched categories", () => {
  const link = {
    id: "a",
    type: "link" as const,
    title: "x",
    categoryIds: [],
    isPinned: false,
    createdAt: 1,
    updatedAt: 1,
  };
  expect(describeResult({ status: "saved", item: link, autoCategories: ["GitHub"] }, "Inbox")).toBe(
    "Saved to Links · Inbox, GitHub",
  );
});

test("a save past the warning level says how full storage is", () => {
  expect(describeResult({ status: "saved", item, storageWarning: 0.934 })).toBe(
    "Saved to Images · Storage 93% full",
  );
  expect(describeResult({ status: "saved", item, storageWarning: 1.2 })).toBe(
    "Saved to Images · Storage 100% full",
  );
});
