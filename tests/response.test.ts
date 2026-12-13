import assert from "node:assert/strict";
import { test } from "node:test";
import {
  checkReply,
  answerGroups,
  copyText,
  citations,
  pageRanges,
} from "../apps/web/src/lib/response.ts";
import {
  parseGrounded,
  relevant,
  answerQuestion,
} from "../apps/worker/src/chat.ts";
import { planQuestion, readContext } from "../apps/worker/src/conversation.ts";
import app from "../apps/worker/src/index.ts";

const sourceUrl =
  "https://backend-apps.cne.gob.ec/vi/api/Catalogos/PlanTrabajo/140/1/2";
const plan = { sourceUrl, pages: [4] };
const catalog = ["Ana Luna", "Manuel Mora", "Andrea Villa"].map((name, i) => ({
  id: "id" + i,
  name,
  office: "Alcaldía",
  jurisdiction: i === 2 ? "Guayaquil" : "Durán",
  plans: [plan],
  documentCount: 1,
}));
const row = {
  documentId: "d1",
  candidate: "Ana Luna",
  office: "Alcaldía",
  jurisdiction: "Durán",
  page: 4,
  sourceUrl,
  title: "Plan",
  excerpt: "Ampliar las rutas de transporte público con 3 líneas nuevas.",
};
const passage = { ...row, sourceUrl: sourceUrl + "#page=4" };
const item = {
  source: 1,
  text: "propone ampliar las rutas de transporte público con 3 líneas nuevas.",
  quote: "Ampliar las rutas de transporte público",
};
test("las comparaciones no duplican candidaturas ni reutilizan un resumen basado en elementos descartados", () => {
  const result = parseGrounded(
    {
      summary: "Los dos planes cambian las rutas de transporte público",
      items: [
        item,
        {
          ...item,
          source: 2,
          text: "busca ampliar las rutas de transporte público.",
        },
        { ...item, source: 3 },
      ],
    },
    [
      passage,
      { ...passage, page: 7 },
      { ...passage, candidate: "Manuel Mora" },
    ],
    catalog,
  );
  assert.deepEqual(
    result.points.map((p) => p.source),
    [0, 2],
  );
  assert.equal(result.lead, undefined);
});
test("la pregunta sobre diferencias conserva los dos nombres y el tema inicial", () => {
  const plan = planQuestion("¿En qué se diferencian?", catalog, undefined, {
    ids: ["id0", "id1"],
    order: ["id0", "id1"],
    topic: "transporte publico",
  });
  assert.ok("scope" in plan);
  assert.equal(plan.scope.topic, "transporte publico");
  assert.deepEqual(plan.scope.ids, ["id0", "id1"]);
});

test("una errata por transposición conserva el tema y el territorio", () => {
  const result = planQuestion(
    "¿Qué propone sobre tranpsorte público en Durán?",
    catalog,
  );
  assert.ok("scope" in result);
  assert.equal(result.scope.topic, "transporte publico");
  assert.equal(result.scope.area, "Durán");
});
test("resuelve una errata en el nombre y conserva la candidatura en el seguimiento", () => {
  const candidates = [
    {
      ...catalog[0],
      id: "cynthia",
      name: "Cynthia Viteri Jiménez",
      jurisdiction: "Guayaquil",
    },
  ];
  const first = planQuestion("Que propone cyntia en sus planes", candidates);
  assert.ok("scope" in first);
  assert.deepEqual(first.scope.ids, ["cynthia"]);
  assert.equal(first.scope.topic, "principales propuestas");
  const follow = planQuestion(
    "Cynthia que propone sobre la seguridad",
    candidates,
    undefined,
    first.scope,
  );
  assert.ok("scope" in follow);
  assert.deepEqual(follow.scope.ids, ["cynthia"]);
  assert.equal(follow.scope.topic, "seguridad");
  const overview = planQuestion(
    "Que propone Ayala",
    [
      ...candidates,
      { ...catalog[1], id: "ayala", name: "Pablo Israel Ayala Calle" },
    ],
    undefined,
    follow.scope,
  );
  assert.ok("scope" in overview);
  assert.equal(overview.scope.topic, "principales propuestas");
  assert.deepEqual(overview.scope.ids, ["ayala"]);
});
test("un nombre ambiguo conserva la pregunta al pedir una aclaración", () => {
  const result = planQuestion("¿Qué propone Andrés sobre salud?", [
    { ...catalog[0], name: "Andrés Luna" },
    { ...catalog[1], name: "Andrés Mora" },
  ]);
  assert.ok("suggestions" in result);
  assert.deepEqual(result.suggestions, [
    "¿Qué propone Andrés Luna sobre salud?",
    "¿Qué propone Andrés Mora sobre salud?",
  ]);
});
const mock = {
  catalog: async () => catalog,
  search: async () => [row],
  findQuote: async () => [],
};

test("la respuesta contiene la medida y una cita original, aunque el proveedor devuelva JSON como texto", () => {
  const parsed = parseGrounded(
    { response: JSON.stringify({ items: [item] }) },
    [passage],
    catalog,
  );
  assert.equal(parsed.points[0].text, item.text);
  assert.equal(parsed.points[0].quote, item.quote);
  assert.equal(parsed.points[0].source, 0);
});
test("nunca publica cifras, páginas, enlaces o citas inventadas por el modelo", () => {
  for (const change of [
    { source: 2 },
    { source: 0, quote: "", text: "" },
    { quote: "Se pagará mañana" },
    { text: "propone ampliar a 32 líneas." },
    { text: "propone ampliar las rutas https://example.com" },
    { text: "recomiendo votar por Ana Luna." },
  ]) {
    const parsed = () =>
      parseGrounded({ items: [{ ...item, ...change }] }, [passage], catalog);
    if (change.source === 0) assert.equal(parsed().points.length, 0);
    else assert.throws(parsed);
  }
});
test("las preguntas de seguimiento mantienen el tema y cambian de territorio o candidatura", () => {
  const first = planQuestion(
    "¿Qué propone Ana Luna sobre transporte público?",
    catalog,
  );
  assert.ok("scope" in first);
  assert.deepEqual(first.scope.ids, ["id0"]);
  assert.equal(first.scope.topic, "transporte publico");
  const next = planQuestion(
    "¿Y en Guayaquil?",
    catalog,
    undefined,
    first.scope,
  );
  assert.ok("scope" in next);
  assert.equal(next.scope.area, "Guayaquil");
  assert.deepEqual(next.scope.ids, []);
  assert.equal(next.scope.topic, "transporte publico");
  const last = planQuestion(
    "¿Y sobre empleo?",
    catalog,
    undefined,
    first.scope,
  );
  assert.ok("scope" in last);
  assert.equal(last.scope.topic, "empleo");
  assert.deepEqual(last.scope.ids, ["id0"]);
});
test("compara dos nombres y resuelve la segunda candidatura en el orden mostrado", () => {
  const a = planQuestion("Compara a Luna y Mora en seguridad", catalog);
  assert.ok("scope" in a);
  assert.deepEqual(a.scope.ids, ["id0", "id1"]);
  const next = planQuestion("¿Y el segundo?", catalog, undefined, {
    ...a.scope,
    order: ["id1", "id0"],
  });
  assert.ok("scope" in next);
  assert.deepEqual(next.scope.ids, ["id0"]);
  assert.equal(next.scope.topic, "seguridad");
  assert.equal(
    readContext({ topic: "salud", ids: ["id0"], order: [{}] }),
    undefined,
  );
});
test("evita mezclar transporte de residuos, distribución de agua y presupuestos históricos con transporte público", () => {
  for (const text of [
    "Establecer rutas de tanqueros.",
    "Recolección, transporte y tratamiento de residuos.",
    "Monto codificado 2024 (USD) para transporte público.",
  ])
    assert.equal(relevant("transporte publico", text), false);
  assert.equal(relevant("transporte publico", row.excerpt), true);
});
test("cuando no hay monto, se abstiene aunque reciba datos inventados del cliente", async () => {
  const reply = await answerQuestion(
    "¿Cuánto costaría?",
    undefined,
    {
      ids: ["id0"],
      topic: "transporte publico",
      order: [],
      passages: [{ excerpt: "100 dólares" }],
    },
    mock,
  );
  assert.match(reply.message, /no se indica cuánto/);
  assert.ok(!JSON.stringify(reply).includes("100 dólares"));
});
test("si falla la IA conserva el texto del plan y rechaza referencias ajenas al catálogo", async () => {
  const result = await answerQuestion(
    "¿Qué propone Ana Luna sobre transporte público?",
    undefined,
    undefined,
    {
      ...mock,
      search: async () => [
        row,
        { ...row, page: 7 },
        { ...row, sourceUrl: "https://evil.test/a" },
      ],
    },
    {
      run: async () => {
        throw Error("fallo");
      },
    } as unknown as Ai,
  );
  assert.equal(result.mode, "extract");
  assert.deepEqual(result.passages, [passage]);
  assert.match(copyText(result), /#page=4/);
});
test("un panorama busca medidas de ejes distintos y el texto copiado agrupa la candidatura", async () => {
  const excerpts = [
    "Ampliar las rutas de transporte público en barrios periféricos.",
    "Mantener operativas las plantas de tratamiento de aguas residuales.",
    "Fortalecer la adaptación al cambio climático en los barrios.",
  ];
  const result = await answerQuestion(
    "¿Qué propone Ana Luna?",
    undefined,
    undefined,
    {
      ...mock,
      search: async (query, id) => {
        assert.equal(id, "id0");
        const excerpt = /transporte/.test(query)
          ? excerpts[0]
          : /alcantarillado/.test(query)
            ? excerpts[1]
            : /conservacion/.test(query)
              ? excerpts[2]
              : undefined;
        return excerpt ? [{ ...row, excerpt }] : [];
      },
    },
    {
      run: async () => ({
        items: [
          {
            source: 1,
            quote: "rutas de transporte público",
            text: "propone ampliar el transporte público en barrios periféricos y promoviendo.",
          },
          {
            source: 2,
            quote: "plantas de tratamiento de aguas residuales",
            text: "plantea mantener operativas las plantas de tratamiento de aguas residuales.",
          },
          {
            source: 3,
            quote: "adaptación al cambio climático",
            text: "busca fortalecer la adaptación al cambio climático en los barrios.",
          },
          {
            source: 3,
            quote: "adaptación al cambio climático",
            text: "promueve la adaptación al cambio climático en los barrios.",
          },
        ],
      }),
    } as unknown as Ai,
  );
  assert.equal(result.mode, "ai");
  const groups = answerGroups(result);
  assert.equal(groups.length, 1);
  assert.equal(
    groups[0].points[0].text,
    "Propone ampliar el transporte público en barrios periféricos.",
  );
  assert.deepEqual(
    groups[0].points.map((p) => p.source.theme),
    [
      "Movilidad y transporte",
      "Agua y saneamiento",
      "Ambiente y gestión de riesgos",
    ],
  );
  assert.equal(copyText(result).match(/Ana Luna/g)?.length, 1);
  assert.match(copyText(result), /#page=4/);
});
test("el chat rechaza entradas inválidas, respeta el límite y no elige por el elector", async () => {
  for (const body of [
    { question: " " },
    { question: "texto", candidateId: "invalido" },
    { question: "x".repeat(351) },
  ]) {
    const response = await app.request("/api/chat", {
      method: "POST",
      body: JSON.stringify(body),
    });
    assert.equal(response.status, 400);
  }
  const limited = await app.request(
    "/api/chat",
    { method: "POST", body: JSON.stringify({ question: "Hola" }) },
    {
      SUPABASE_URL: "https://test.invalid",
      SUPABASE_PUBLISHABLE_KEY: "test",
      CHAT_LIMIT: { limit: async () => ({ success: false }) },
    },
  );
  assert.equal(limited.status, 429);
  const neutral = planQuestion("¿Por quién debo votar?", catalog);
  assert.ok("message" in neutral);
  assert.match(neutral.message, /comparar/);
});
test("el contraste distingue desacuerdos y una cita literal indica página y autor", () => {
  const reply = checkReply("claim", { passages: [passage, passage] }, [
    "supported",
    "contradicted",
  ]);
  assert.match(reply.message, /contradicen/);
  assert.equal(citations(reply).length, 2);
  assert.match(
    checkReply("quote", { passages: [passage] }).message,
    /página 4 del plan de Ana Luna/,
  );
  assert.equal(pageRanges([1, 2, 4, 6, 7]), "1–2, 4, 6–7");
});
