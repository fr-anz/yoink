import { useEffect, useState } from "react";
import { db, watchItems } from "../lib/db";
import type { SavedItem } from "../types/vault";

export function useItems() {
  const [items, setItems] = useState<SavedItem[]>();
  useEffect(() => watchItems(db, setItems), []);
  return items;
}
