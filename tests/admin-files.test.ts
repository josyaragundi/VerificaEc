import assert from "node:assert/strict";
import { test } from "node:test";
import {
  sourceDisplayName,
  sourceFileAccept,
  sourceImageRegions,
  sourceObjectName,
  mergeSourceText,
  officialSourcePageUrl,
  officialSourceUrl,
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

test("reconoce el enlace directo y conserva la procedencia al quitar la referencia de página", () => {
  const url =
    "https://backend-apps.cne.gob.ec/vi/api/Catalogos/PlanTrabajo/140/1522/4707";
  assert.equal(officialSourceUrl(" " + url + "#page=3 "), url);
  assert.equal(
    officialSourceUrl(url.replace(".gob.ec", ".gob.ec.example.org")),
    "",
  );
  assert.equal(officialSourceUrl(url + "?redirect=other"), "");
});

test("acepta únicamente páginas HTTPS del dominio oficial del CNE", () => {
  assert.equal(
    officialSourcePageUrl("https://www.cne.gob.ec/planificacion-electoral/"),
    "https://www.cne.gob.ec/planificacion-electoral",
  );
  assert.equal(
    officialSourcePageUrl("http://www.cne.gob.ec/planificacion-electoral"),
    "",
  );
  assert.equal(
    officialSourcePageUrl("https://cne.gob.ec.example.org/fuente"),
    "",
  );
});

test("combina texto digital y OCR sin repetir líneas ni trasladar datos personales", () => {
  assert.equal(
    mergeSourceText("Atención a los barrios.\nContacto persona@example.org", [
      "Atencion a los barrios.\nNueva biblioteca comunitaria.\nCédula 1234567890",
      "Nueva biblioteca comunitaria.\n[SIN_TEXTO]",
    ]),
    "Atención a los barrios.\nNueva biblioteca comunitaria.",
  );
});

test("delimita las regiones escaneadas y recorta los bordes de la página", () => {
  assert.deepEqual(
    sourceImageRegions(
      [
        0.25, 0.5, 0.25, 0.75, 0.75, 0.5, 0.25, 0.5, 0.25, 0.75, 0.75, 0.5,
        -0.25, 0, -0.25, 0.25, 0.25, 0,
      ],
      800,
      1200,
    ),
    [
      { x: 0, y: 0, width: 200, height: 300 },
      { x: 200, y: 600, width: 400, height: 300 },
    ],
  );
});
