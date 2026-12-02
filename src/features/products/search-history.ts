const key = "wimifarma:recent-searches:v1";
export function recentSearches(storage: Pick<Storage, "getItem">): string[] {
  try {
    const values: unknown = JSON.parse(storage.getItem(key) ?? "[]");
    return Array.isArray(values) ? values.filter((value): value is string => typeof value === "string" && value.trim().length >= 2 && value.length <= 80).slice(0, 3) : [];
  } catch { return []; }
}
export function rememberSearch(storage: Pick<Storage, "getItem" | "setItem">, query: string): string[] {
  const value = query.trim().slice(0, 80);
  const previous = recentSearches(storage);
  if (value.length < 2) return previous;
  const next = [value, ...previous.filter(item => item.toLocaleLowerCase("pt-BR") !== value.toLocaleLowerCase("pt-BR"))].slice(0, 3);
  try { storage.setItem(key, JSON.stringify(next)); } catch { /* Storage can be disabled. Search remains available. */ }
  return next;
}
