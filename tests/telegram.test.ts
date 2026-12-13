import assert from "node:assert/strict";
import { test } from "node:test";
import type { ChatContext } from "@verifica-ec/shared";
import app from "../apps/worker/src/index.ts";
import type { TelegramBindings } from "../apps/worker/src/telegram.ts";

const secret = "a".repeat(64);
const env = { TELEGRAM_WEBHOOK_SECRET: secret };
const source =
  "https://backend-apps.cne.gob.ec/vi/api/Catalogos/PlanTrabajo/140/1/2";
const chatId = 121;

function update(text: string, type = "private") {
  return {
    update_id: 1,
    message: { chat: { id: chatId, type }, text },
  };
}

function delivered(
  body: unknown,
  header = secret,
  bindings: TelegramBindings = env,
) {
  return app.request(
    "/api/telegram/webhook",
    {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "X-Telegram-Bot-Api-Secret-Token": header,
      },
      body: JSON.stringify(body),
    },
    bindings,
  );
}

test("el webhook exige la clave y omite chats grupales y eventos sin mensaje", async () => {
  assert.equal(
    (await app.request("/api/telegram/webhook", { method: "POST" })).status,
    503,
  );
  assert.equal((await delivered(update("/start"), "")).status, 401);
  assert.equal((await delivered(update("/start"), "b".repeat(64))).status, 401);
  assert.equal((await delivered(update("/start", "group"))).status, 204);
  assert.equal((await delivered({ update_id: 1 })).status, 204);
  assert.equal((await delivered(null)).status, 400);
});

test("Telegram ofrece ayuda y valida las consultas y las citas antes de usar el catálogo", async () => {
  const welcome = await (
    await delivered(update("/start@VerificaEC_bot"))
  ).json();
  assert.equal(welcome.method, "sendMessage");
  assert.equal(welcome.chat_id, chatId);
  assert.equal(welcome.link_preview_options.is_disabled, true);
  assert.match(welcome.text, /\/cita/);
  assert.match(
    (await (await delivered(update("/cita dos palabras"))).json()).text,
    /3 a 24/,
  );
  assert.match(
    (await (await delivered(update("a".repeat(351)))).json()).text,
    /350/,
  );
});

test("el cotejo por Telegram conserva los enlaces del CNE a la página correspondiente", async (t) => {
  const passage = {
    document_id: "8d9a4316-8a29-4d18-a940-d0622d1ba1e7",
    candidate: "Candidatura de ejemplo",
    source_url: source,
    page: 5,
    excerpt: "Atención a la ciudadanía",
  };
  const request = t.mock.method(globalThis, "fetch", async (url: URL) => {
    assert.equal(url.pathname, "/rest/v1/rpc/verify_electoral_quote");
    return Response.json([
      passage,
      { ...passage, page: 6, source_url: "https://example.invalid/" },
    ]);
  });
  const response = await delivered(
    update("/cita «Atención a la ciudadanía»"),
    secret,
    {
      ...env,
      SUPABASE_URL: "https://test.invalid",
      SUPABASE_PUBLISHABLE_KEY: "test-key",
    },
  );
  const data = await response.json();
  assert.equal(request.mock.callCount(), 1);
  assert.match(data.text, /Atención a la ciudadanía/);
  assert.equal(data.reply_markup.inline_keyboard[0][0].url, source + "#page=5");
  assert.equal(data.reply_markup.inline_keyboard.length, 2);
});

test("una pregunta en Telegram reutiliza el buscador y entrega fragmentos del catálogo", async (t) => {
  const id = "8d9a4316-8a29-4d18-a940-d0622d1ba1e7";
  const candidate = "Candidatura de ejemplo";
  const passage = {
    document_id: id,
    candidate,
    office: "Alcaldía",
    jurisdiction: "Durán",
    source_url: source,
    page: 5,
    excerpt:
      "Construir drenajes para prevenir inundaciones en barrios vulnerables.",
  };
  t.mock.method(globalThis, "fetch", async (url: URL) => {
    if (url.pathname.endsWith("/electoral_catalog_with_coverage")) {
      return Response.json([
        {
          id,
          name: candidate,
          office: passage.office,
          jurisdiction: passage.jurisdiction,
          document_count: 1,
          plans: [{ sourceUrl: source, pages: [5] }],
        },
      ]);
    }
    assert.equal(url.pathname, "/rest/v1/rpc/search_electoral_evidence");
    return Response.json([passage]);
  });
  const response = await delivered(
    update("¿Qué proponen para prevenir inundaciones?"),
    secret,
    {
      ...env,
      SUPABASE_URL: "https://test.invalid",
      SUPABASE_PUBLISHABLE_KEY: "test-key",
    },
  );
  const data = await response.json();
  assert.match(data.text, /Construir drenajes/);
  assert.equal(data.reply_markup.inline_keyboard[0][0].url, source + "#page=5");
});

test("Telegram conserva la candidatura entre mensajes y distingue delincuencia de seguridad vial", async (t) => {
  const id = "de54812c-2cf6-51c6-8322-514770f348a0";
  const candidate = "Cynthia Viteri Jiménez";
  const plan =
    "https://backend-apps.cne.gob.ec/vi/api/Catalogos/PlanTrabajo/140/7189/2488";
  const sessions = new Map<string, ChatContext | null>();
  const store = {
    getByName(key: string) {
      return {
        read: async () => sessions.get(key),
        remember: async (_messageId: number, context: ChatContext | null) => {
          sessions.set(key, context);
        },
      };
    },
  };
  t.mock.method(globalThis, "fetch", async (url: URL, init?: RequestInit) => {
    const row = { candidate, office: "Alcaldía", jurisdiction: "Guayaquil" };
    if (url.pathname.endsWith("/electoral_catalog_with_coverage")) {
      return Response.json([
        {
          ...row,
          id,
          name: candidate,
          document_count: 1,
          plans: [{ sourceUrl: plan, pages: [18, 26] }],
        },
      ]);
    }
    const { p_question, p_candidate } = JSON.parse(String(init?.body));
    assert.equal(p_candidate, id);
    const citizenSecurity = p_question === "delincuencia delitos violencia";
    return Response.json([
      {
        ...row,
        document_id: id,
        source_url: plan,
        page: citizenSecurity ? 18 : 26,
        excerpt: citizenSecurity
          ? "Continuaremos contribuyendo en la prevención y mitigación enfocada en la lucha contra la delincuencia."
          : "Fomentar una cultura para la seguridad vial en peatones y conductores.",
      },
    ]);
  });
  const bindings = {
    ...env,
    TELEGRAM_CONTEXT: store as unknown as TelegramBindings["TELEGRAM_CONTEXT"],
    SUPABASE_URL: "https://test.invalid",
    SUPABASE_PUBLISHABLE_KEY: "test-key",
  };
  async function ask(text: string, id: number, messageId: number) {
    const body = {
      update_id: messageId,
      message: { text, message_id: messageId, chat: { id, type: "private" } },
    };
    return (await delivered(body, secret, bindings)).json();
  }
  await ask("/start", chatId, 1);
  assert.match(
    (await ask("Que propone cyntia en sus planes", chatId, 2)).text,
    /Cynthia/,
  );
  const follow = await ask("sobre seguridad", chatId, 3);
  assert.match(follow.text, /delincuencia/);
  assert.doesNotMatch(follow.text, /seguridad vial/);
  assert.equal(
    follow.reply_markup.inline_keyboard[0][0].url,
    plan + "#page=18",
  );
  assert.match(
    (await ask("sobre seguridad", chatId + 1, 1)).text,
    /De qué candidatura/,
  );
  await ask("/start", chatId, 4);
  assert.match(
    (await ask("sobre seguridad", chatId, 5)).text,
    /De qué candidatura/,
  );
});
