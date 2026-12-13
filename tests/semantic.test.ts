import assert from "node:assert/strict";
import { test } from "node:test";
import { decideRelation } from "../apps/web/src/lib/semantic.ts";

test("la cautela ante cambios de sentido y cifras prevalece sobre un respaldo alto", () => {
  const source = "Optimizar las rutas de recolección en 24 sectores.";
  for (const claim of [
    "Se descarta optimizar las rutas de recolección.",
    "Se optimizarán rutas en 42 sectores.",
    "Se optimizarán rutas únicamente en el centro.",
  ]) {
    assert.equal(
      decideRelation(source, claim, [8, 0, 0]),
      "insufficient_evidence",
    );
  }
  assert.equal(
    decideRelation(source, "Se optimizarán rutas en 24 sectores.", [8, 0, 0]),
    "supported",
  );
});

test("el verificador se abstiene ante ambigüedad y reconoce el orden de etiquetas NLI", () => {
  const args = ["Se ampliará la red.", "La red se reducirá."] as const;
  assert.equal(decideRelation(...args, [0, 0, 5]), "contradicted");
  for (const scores of [[0, 5, 0], [0.3, 0.1, 0.2], [NaN, 0, 0], []]) {
    assert.equal(decideRelation(...args, scores), "insufficient_evidence");
  }
});
