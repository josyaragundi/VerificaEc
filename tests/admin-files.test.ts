import assert from "node:assert/strict";
import { test } from "node:test";
import {
  sourceDisplayName,
  sourceFileAccept,
  sourceObjectName,
  validateSourceFile,
} from "../apps/web/src/lib/admin-files.ts";

test("valida el mismo archivo tanto al arrastrarlo como al seleccionarlo", () => {
  assert.equal(
    validateSourceFile({ name: "Plan.PDF", size: 25 }).contentType,
    "application/pdf",
  );
  assert.ok(validateSourceFile({ name: "Plan.pdf.exe", size: 25 }).error);
  assert.ok(validateSourceFile({ name: "Plan.docx", size: 0 }).error);
  assert.ok(validateSourceFile({ name: "Plan.txt", size: 50_000_001 }).error);
});

test("muestra los archivos de subidas anteriores sin el identificador interno", () => {
  assert.equal(
    sourceDisplayName("f002a18d-6022-44aa-a3a2-347326d4670a-Plan_original.pdf"),
    "Plan_original.pdf",
  );
  assert.equal(
    sourceObjectName("Año 2026 / Guayas.PDF"),
    "Ano 2026  Guayas.pdf",
  );
});

test("acepta escaneos en PNG, JPEG y WebP en el mismo formulario", () => {
  for (const [extension, mime] of [
    ["png", "image/png"],
    ["jpg", "image/jpeg"],
    ["jpeg", "image/jpeg"],
    ["webp", "image/webp"],
  ]) {
    assert.ok(sourceFileAccept.split(",").includes("." + extension));
    assert.equal(
      validateSourceFile({ name: "Escaneo." + extension, size: 30 })
        .contentType,
      mime,
    );
  }
  assert.ok(validateSourceFile({ name: "Escaneo.svg", size: 30 }).error);
});
