import assert from "node:assert/strict";
import { test } from "node:test";
import app from "../apps/worker/src/index.ts";

const env = {
  SUPABASE_URL: "https://test.invalid",
  SUPABASE_PUBLISHABLE_KEY: "test-key",
};
const id = "8d9a4316-8a29-4d18-a940-d0622d1ba1e7";
const source =
  "https://backend-apps.cne.gob.ec/vi/api/Catalogos/PlanTrabajo/140/1/2";

test("el catálogo conserva las páginas discontinuas y filtra enlaces ajenos al CNE", async (context) => {
  const plan = { sourceUrl: source, pages: [3, 5, 6] };
  context.mock.method(globalThis, "fetch", async (url: URL) => {
    assert.equal(url.pathname, "/rest/v1/rpc/electoral_catalog_with_coverage");
    return Response.json([
      {
        id,
        name: "Prueba",
        document_count: 3,
        plans: [
          plan,
          { ...plan, sourceUrl: "https://test.invalid/" },
          { ...plan, pages: [0] },
        ],
      },
    ]);
  });
  const result = await app.request("/api/catalog", {}, env);
  assert.equal(result.status, 200);
  const [candidate] = await result.json();
  assert.deepEqual(candidate.plans, [plan]);
  assert.equal(candidate.documentCount, 1);
});

test("la cita con comillas y filtro exige las palabras originales", async (context) => {
  const passage = {
    document_id: id,
    candidate: "Prueba",
    source_url: source,
    page: 5,
    excerpt: "Atención a la ciudadanía",
  };
  context.mock.method(
    globalThis,
    "fetch",
    async (url: URL, options: RequestInit) => {
      assert.equal(url.pathname, "/rest/v1/rpc/verify_electoral_quote");
      assert.deepEqual(JSON.parse(String(options.body)), {
        p_candidate: id,
        p_quote: "Atención a la ciudadanía",
      });
      return Response.json([
        passage,
        { ...passage, excerpt: "Atención a la comunidad" },
      ]);
    },
  );
  const response = await app.request(
    "/api/consult",
    {
      method: "POST",
      body: JSON.stringify({
        question: "«Atención a la ciudadanía»",
        mode: "quote",
        candidateId: id,
      }),
    },
    env,
  );
  const { passages } = await response.json();
  assert.equal(passages.length, 1);
  assert.equal(passages[0].sourceUrl, source + "#page=5");
});

test("la comprobación rechaza citas fuera del intervalo de 3 a 24 palabras", async () => {
  for (const question of ["dos palabras", "otra ".repeat(25)]) {
    const response = await app.request(
      "/api/consult",
      {
        method: "POST",
        body: JSON.stringify({ question, mode: "quote" }),
      },
      env,
    );
    assert.equal(response.status, 400);
  }
});
