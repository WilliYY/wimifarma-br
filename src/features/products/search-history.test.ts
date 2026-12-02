import assert from "node:assert/strict";
import test from "node:test";
import { recentSearches, rememberSearch } from "./search-history";
test("histórico guarda três buscas confirmadas, recentes e únicas", () => {
 let value: string | null = null;
 const storage = { getItem: () => value, setItem: (_key: string, next: string) => { value = next; } };
 for (const query of ["losartana", "vitamina C", "7896523200576", "  LOSARTANA "]) rememberSearch(storage, query);
 assert.deepEqual(recentSearches(storage), ["LOSARTANA", "7896523200576", "vitamina C"]);
 rememberSearch(storage, "p");
 assert.deepEqual(recentSearches(storage), ["LOSARTANA", "7896523200576", "vitamina C"]);
});
test("histórico tolera dados inválidos e armazenamento bloqueado", () => {
 for (const value of ["broken", "null", "{}", '[null, 1, "p"]']) assert.deepEqual(recentSearches({ getItem: () => value }), []);
 assert.deepEqual(rememberSearch({ getItem: () => { throw Error("blocked"); }, setItem: () => { throw Error("blocked"); } }, "vitamina"), ["vitamina"]);
});
