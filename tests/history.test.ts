import assert from "node:assert/strict";
import { test } from "node:test";
import app from "../apps/worker/src/index.ts";
import { filterChats, restoreTurns } from "../apps/web/src/lib/history.ts";

const context = { topic: "transporte", ids: ["c1"], order: ["c1"] };
const source = {
  candidate: "Ana Luna",
  office: "Alcaldía",
  jurisdiction: "Durán",
  page: 3,
  sourceUrl:
    "https://backend-apps.cne.gob.ec/vi/api/Catalogos/PlanTrabajo/140/1/2#page=3",
  excerpt: "Rutas de buses.",
};
const rows = [
  { turn_id: "t1", role: "user", content: "¿Qué propone?", snapshot: null },
  {
    turn_id: "t1",
    role: "assistant",
    content: "Rutas",
    snapshot: {
      mode: "chat",
      candidateId: "c1",
      context,
      reply: {
        mode: "ai",
        points: [{ source: 0, text: "plantea rutas", quote: "Rutas" }],
        message: "",
        suggestions: ["¿Hay plazos?"],
        passages: [source],
      },
    },
  },
];
test("restaura contexto, pregunta y referencias originales sin generar otra respuesta", () => {
  const [turn] = restoreTurns(rows);
  assert.equal(turn.question, "¿Qué propone?");
  assert.deepEqual(turn.context, context);
  assert.equal(turn.reply?.passages[0].sourceUrl, source.sourceUrl);
  assert.equal(turn.candidateId, "c1");
  assert.deepEqual(turn.reply?.suggestions, ["¿Hay plazos?"]);
});
test("rechaza chats truncados, respuestas sin su pregunta, citas ajenas y páginas manipuladas", () => {
  assert.throws(() => restoreTurns(rows.slice(0, 1)));
  assert.throws(() => restoreTurns([rows[0], { ...rows[1], turn_id: "otra" }]));
  for (const bad of ["javascript:alert(1)", source.sourceUrl + "2"]) {
    const clone = structuredClone(rows);
    clone[1].snapshot!.reply.passages[0].sourceUrl = bad;
    assert.throws(() => restoreTurns(clone));
  }
  const clone = structuredClone(rows);
  clone[1].snapshot!.reply.points[0].source = 50;
  assert.throws(() => restoreTurns(clone));
});
test("busca chats por título sin distinguir tildes ni mayúsculas", () => {
  const chats = ["Durán y transporte", "Educación"].map((title, i) => ({
    id: String(i),
    title,
    updated_at: "",
  }));
  assert.deepEqual(filterChats(chats, " DURAN "), [chats[0]]);
  assert.deepEqual(filterChats(chats, ""), chats);
});
test("la configuración de acceso solo publica una clave de cliente, nunca secretos", async () => {
  const url = "https://example.supabase.co";
  const get = (key: string) =>
    app.request(
      "/api/auth/config",
      {},
      {
        SUPABASE_URL: url,
        SUPABASE_PUBLISHABLE_KEY: key,
        SUPABASE_SERVICE_ROLE_KEY: "nunca",
      },
    );
  for (const wrong of ["", "sb_secret_123", "jwt-administrativo"]) {
    const response = await get(wrong);
    assert.equal(response.status, 503);
    assert.doesNotMatch(
      await response.text(),
      /nunca|sb_secret|jwt-administrativo/,
    );
  }
  const response = await get("sb_publishable_prueba");
  assert.deepEqual(await response.json(), {
    url,
    key: "sb_publishable_prueba",
  });
  assert.match(response.headers.get("cache-control") ?? "", /no-store/);
});
