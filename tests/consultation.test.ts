import assert from "node:assert/strict";
import { test } from "node:test";
import app from "../apps/worker/src/index.ts";

test("la consulta cita el PDF oficial y descarta enlaces de otra procedencia", async (context) => {
  const env = {
    SUPABASE_URL: "https://test.invalid",
    SUPABASE_PUBLISHABLE_KEY: "test-key",
  };
  const official =
    "https://backend-apps.cne.gob.ec/vi/api/Catalogos/PlanTrabajo/140/1/2";
  const passage = {
    document_id: "8d9a4316-8a29-4d18-a940-d0622d1ba1e7",
    title: "Plan de prueba",
    candidate: "Candidatura de prueba",
    office: "Alcaldía",
    jurisdiction: "Durán",
    source_url: official,
    page: 12,
    excerpt: "Medidas de ⟦drenaje⟧ en el sector urbano.",
  };
  context.mock.method(
    globalThis,
    "fetch",
    async (url: URL, init: RequestInit) => {
      assert.equal(
        url.href,
        "https://test.invalid/rest/v1/rpc/search_electoral_evidence",
      );
      assert.deepEqual(JSON.parse(String(init.body)), {
        p_question: "drenaje",
        p_candidate: null,
      });
      return Response.json([
        passage,
        { ...passage, source_url: "https://test.invalid/document.pdf" },
      ]);
    },
  );
  const response = await app.request(
    "/api/consult",
    { method: "POST", body: JSON.stringify({ question: "drenaje" }) },
    env,
  );
  assert.equal(response.status, 200);
  const { passages } = await response.json();
  assert.equal(passages.length, 1);
  assert.equal(passages[0].sourceUrl, `${official}#page=12`);
  assert.equal(passages[0].excerpt, "Medidas de drenaje en el sector urbano.");
});

test("la API valida la entrada y anuncia cuando no hay una base configurada", async () => {
  const badQuery = await app.request("/api/consult", {
    method: "POST",
    body: JSON.stringify({ question: "    " }),
  });
  assert.equal(badQuery.status, 400);
  const unavailable = await app.request("/api/catalog");
  assert.equal(unavailable.status, 503);
});

test("el OCR de archivos privados requiere sesión", async () => {
  const response = await app.request("/api/ocr", {
    method: "POST",
    body: "{}",
  });
  assert.equal(response.status, 401);
});
