import { test } from "node:test";
import assert from "node:assert/strict";
import {
  coverage,
  filterPlans,
  territory,
} from "../apps/web/src/lib/catalog.ts";

const candidates = [
  ["Ana María Luna", "Alcaldía", "Durán"],
  ["Diana Cruz", "Alcaldía", "Guayaquil"],
  ["Rosa Luna", "Prefectura", "Guayas"],
].map(([name, office, jurisdiction], i) => ({
  id: String(i),
  name,
  office,
  jurisdiction,
  documentCount: 1,
  plans: [{ sourceUrl: "https://example.invalid/" + i, pages: [2, 4, 5] }],
}));

test("la búsqueda admite tildes, nombres parciales y términos en distinto orden", () => {
  assert.deepEqual(filterPlans(candidates, " DURAN, luna maria ", ""), [
    candidates[0],
  ]);
  assert.deepEqual(filterPlans(candidates, "Alcaldia Guayaquil", ""), [
    candidates[1],
  ]);
  assert.deepEqual(filterPlans(candidates, "luna", ""), [
    candidates[0],
    candidates[2],
  ]);
});
test("el nombre y el territorio se aplican juntos y se pueden limpiar", () => {
  assert.deepEqual(candidates.map(territory), [
    "Durán",
    "Guayaquil",
    "Prefectura",
  ]);
  assert.deepEqual(filterPlans(candidates, "Luna", "Prefectura"), [
    candidates[2],
  ]);
  assert.deepEqual(filterPlans(candidates, "Luna", "Guayaquil"), []);
  assert.deepEqual(filterPlans(candidates, "", ""), candidates);
});
test("la cobertura cuenta planes y páginas seleccionadas aunque cambie el catálogo", () => {
  assert.deepEqual(coverage([]), { plans: 0, pages: 0 });
  assert.deepEqual(coverage(candidates), { plans: 3, pages: 9 });
  assert.deepEqual(
    coverage([
      {
        ...candidates[0],
        plans: [...candidates[0].plans, ...candidates[1].plans],
      },
    ]),
    { plans: 2, pages: 6 },
  );
});
