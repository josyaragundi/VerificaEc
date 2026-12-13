import { consultElectoralPlans } from "@verifica-ec/rag-engine";
import type { HealthResponse } from "@verifica-ec/shared";
import {
  unwrapQuote,
  verifyCatalogEntry,
  verifyLiteralQuote,
  verifyProvenance,
} from "@verifica-ec/verification";
import { Hono, type Handler, type MiddlewareHandler } from "hono";
import { bodyLimit } from "hono/body-limit";
import { answerQuestion } from "./chat.ts";
import { createWorkerRetrieval } from "./retrieval.ts";
import { telegram, type TelegramBindings } from "./telegram.ts";

type Bindings = TelegramBindings & Partial<Pick<ReviewEnv, "AI">>;

const app = new Hono<{ Bindings: Bindings }>();
app.use("/api/*", async (c, next) => {
  c.header("Cache-Control", "private, no-store");
  c.header("X-Content-Type-Options", "nosniff");
  await next();
});
app.route("/api/telegram", telegram);

// Nunca serializar el entorno ni aceptar una clave administrativa como publicable.
app.get("/api/auth/config", (c) => {
  const url = c.env?.SUPABASE_URL;
  const key = c.env?.SUPABASE_PUBLISHABLE_KEY;
  if (!url || !/^sb_publishable_[A-Za-z0-9_-]+$/.test(key ?? ""))
    return c.json({ error: "Acceso temporalmente no disponible." }, 503);
  return c.json({ url, key });
});
const candidateUuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

app.get("/health", (context) => context.json<HealthResponse>({ status: "ok" }));

const requireAdmin: MiddlewareHandler<{ Bindings: Bindings }> = async (
  context,
  next,
) => {
  const token = context.req.header("authorization");
  if (!token?.startsWith("Bearer "))
    return context.json({ error: "Inicia sesión como administrador." }, 401);
  const { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } = context.env;
  if (!SUPABASE_URL || !SUPABASE_PUBLISHABLE_KEY)
    return context.json(
      { error: "La administración no está disponible." },
      503,
    );
  const allowed = await fetch(new URL("/rest/v1/rpc/is_admin", SUPABASE_URL), {
    method: "POST",
    headers: { apikey: SUPABASE_PUBLISHABLE_KEY, authorization: token },
    signal: AbortSignal.timeout(8000),
  })
    .then(async (response) => response.ok && (await response.json()) === true)
    .catch(() => false);
  if (!allowed)
    return context.json(
      { error: "Se requieren permisos de administración." },
      403,
    );
  await next();
};

const officialSource: Handler<{ Bindings: Bindings }> = async (context) => {
  const sourceUrl = context.req.query("url") ?? "";
  if (
    !/^https:\/\/backend-apps\.cne\.gob\.ec\/vi\/api\/Catalogos\/PlanTrabajo\/\d+\/\d+\/\d+$/.test(
      sourceUrl,
    )
  )
    return context.json({ error: "La fuente no pertenece al CNE." }, 400);
  try {
    const limit = 50_000_000;
    const response = await fetch(sourceUrl, {
      headers: { accept: "application/pdf" },
      redirect: "error",
      signal: AbortSignal.timeout(35_000),
      cf: { cacheTtl: 300, cacheEverything: true },
    });
    if (!response.ok || !response.body)
      return context.json({ error: "Fuente no disponible." }, 502);
    if (Number(response.headers.get("content-length")) > limit) {
      await response.body.cancel();
      return context.json(
        { error: "La fuente supera el límite permitido." },
        413,
      );
    }
    let bytes = 0;
    const boundedBody = response.body.pipeThrough(
      new TransformStream<Uint8Array, Uint8Array>({
        transform(chunk, controller) {
          bytes += chunk.byteLength;
          if (bytes > limit) throw new Error("source-limit");
          controller.enqueue(chunk);
        },
      }),
    );
    const body = await new Response(boundedBody).arrayBuffer();
    const header = new TextDecoder().decode(body.slice(0, 1024));
    if (!header.includes("%PDF-"))
      return context.json(
        { error: "El enlace del CNE no devolvió un PDF." },
        422,
      );
    if (context.req.path === "/api/source-pdf")
      return context.body(body, 200, { "Content-Type": "application/pdf" });
    const digest = await crypto.subtle.digest("SHA-256", body);
    return context.json({
      sha256: [...new Uint8Array(digest)]
        .map((byte) => byte.toString(16).padStart(2, "0"))
        .join(""),
    });
  } catch (error) {
    if (error instanceof Error && error.message === "source-limit")
      return context.json(
        { error: "La fuente supera el límite permitido." },
        413,
      );
    return context.json({ error: "No se pudo comprobar la fuente." }, 502);
  }
};
app.get("/api/source-digest", requireAdmin, officialSource);
app.get("/api/source-pdf", requireAdmin, officialSource);

app.post(
  "/api/source-embeddings",
  requireAdmin,
  bodyLimit({ maxSize: 150_000 }),
  async (context) => {
    const text = (
      await context.req.json<{ text?: unknown }>().catch(() => null)
    )?.text;
    if (
      !Array.isArray(text) ||
      !text.length ||
      text.length > 16 ||
      !text.every(
        (fragment) =>
          typeof fragment === "string" &&
          fragment.length > 0 &&
          fragment.length <= 7000,
      )
    )
      return context.json(
        { error: "Los fragmentos para indexación no son válidos." },
        400,
      );
    try {
      const result = await context.env.AI?.run("@cf/baai/bge-m3", { text });
      if (
        !result ||
        !("data" in result) ||
        !result.data ||
        result.data.length !== text.length ||
        !result.data.every(
          (vector) => vector.length === 1024 && vector.every(Number.isFinite),
        )
      )
        throw new Error("embeddings");
      return context.json({ vectors: result.data });
    } catch {
      return context.json(
        { error: "La búsqueda semántica no está disponible." },
        502,
      );
    }
  },
);

app.post(
  "/api/ocr",
  requireAdmin,
  bodyLimit({
    maxSize: 8_000_000,
    onError: (context) =>
      context.json(
        { error: "La página enviada para OCR es demasiado grande." },
        413,
      ),
  }),
  async (context) => {
    const { AI } = context.env;
    if (!AI)
      return context.json(
        { error: "El OCR automático no está disponible." },
        503,
      );
    const body = await context.req
      .json<Record<string, unknown> | null>()
      .catch(() => null);
    const image = typeof body?.image === "string" ? body.image : "";
    if (!/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(image))
      return context.json(
        { error: "La página no tiene un formato de imagen válido." },
        400,
      );
    try {
      const result = await AI.run("@cf/moondream/moondream3.1-9B-A2B", {
        task: "query",
        image,
        reasoning: true,
        stream: false,
        max_tokens: 8192,
        question:
          "Lee esta página escaneada y transcribe todo el texto legible en español. Conserva cifras, nombres, encabezados y viñetas. Si una parte no se puede leer, omítela. Si no hay texto, escribe [SIN_TEXTO]. Devuelve únicamente la transcripción, sin describir la imagen ni inventar contenido.",
      });
      const payload =
        typeof result === "object" && result && "result" in result
          ? (result as { result?: unknown }).result
          : result;
      const text =
        typeof payload === "string"
          ? payload
          : typeof payload === "object" && payload
            ? ((
                payload as {
                  answer?: unknown;
                  response?: unknown;
                  description?: unknown;
                  caption?: unknown;
                }
              ).answer ??
              (payload as { response?: unknown }).response ??
              (payload as { description?: unknown }).description ??
              (payload as { caption?: unknown }).caption)
            : "";
      if (typeof text !== "string" || !text.trim()) {
        const shape =
          typeof payload === "object" && payload
            ? Object.entries(payload as unknown as Record<string, unknown>)
                .map(([key, value]) => `${key}:${typeof value}`)
                .join(",")
            : typeof payload;
        return context.json(
          {
            error: `El OCR no produjo texto legible (${shape || "sin respuesta"}).`,
          },
          422,
        );
      }
      return context.json({
        text: text.trim() === "[SIN_TEXTO]" ? "" : text.trim(),
      });
    } catch {
      return context.json(
        { error: "El OCR automático no pudo procesar la página." },
        502,
      );
    }
  },
);

app.post(
  "/api/chat",
  bodyLimit({
    maxSize: 4096,
    onError: (c) => c.json({ error: "La pregunta es demasiado larga." }, 413),
  }),
  async (c) => {
    const body = await c.req
      .json<Record<string, unknown> | null>()
      .catch(() => null);
    const question =
      typeof body?.question === "string" ? body.question.trim() : "";
    const candidate = body?.candidateId;
    if (
      question.length < 2 ||
      question.length > 350 ||
      (candidate !== undefined &&
        (typeof candidate !== "string" || !candidateUuid.test(candidate)))
    )
      return c.json(
        {
          error:
            "Escribe una pregunta de 2 a 350 caracteres y selecciona una candidatura válida.",
        },
        400,
      );
    if (!c.env?.SUPABASE_URL || !c.env.SUPABASE_PUBLISHABLE_KEY)
      return c.json(
        { error: "El catálogo no está disponible en este momento." },
        503,
      );
    try {
      if (c.env.CHAT_LIMIT) {
        const result = await c.env.CHAT_LIMIT.limit({
          key: c.req.header("cf-connecting-ip") ?? "guest",
        });
        if (!result.success)
          return c.json(
            {
              error:
                "Has enviado varias preguntas seguidas. Espera un minuto y vuelve a intentarlo.",
            },
            429,
          );
      }
      const retrieval = createWorkerRetrieval(
        c.env.SUPABASE_URL,
        c.env.SUPABASE_PUBLISHABLE_KEY,
        c.env.AI,
      );
      return c.json(
        await answerQuestion(
          question,
          candidate,
          body?.context,
          retrieval,
          c.env.AI,
        ),
      );
    } catch {
      return c.json(
        {
          error:
            "No pude consultar los planes en este momento. Inténtalo de nuevo.",
        },
        502,
      );
    }
  },
);

app.get("/api/catalog", async (context) => {
  const bindings = context.env;
  if (!bindings?.SUPABASE_URL || !bindings.SUPABASE_PUBLISHABLE_KEY) {
    return context.json(
      { error: "El catálogo remoto todavía no está disponible." },
      503,
    );
  }

  const retrieval = createWorkerRetrieval(
    bindings.SUPABASE_URL,
    bindings.SUPABASE_PUBLISHABLE_KEY,
  );
  try {
    const catalog = await retrieval.catalog();
    return context.json(
      catalog.map(verifyCatalogEntry).filter((entry) => entry.plans.length),
    );
  } catch {
    return context.json(
      { error: "El catálogo remoto no respondió. Inténtalo de nuevo." },
      502,
    );
  }
});

app.post(
  "/api/consult",
  bodyLimit({
    maxSize: 4096,
    onError: (context) =>
      context.json({ error: "La consulta es demasiado larga." }, 413),
  }),
  async (context) => {
    const input = await context.req
      .json<Record<string, unknown> | null>()
      .catch(() => null);
    const rawQuestion =
      typeof input?.question === "string" ? input.question.trim() : "";
    const candidateId = input?.candidateId;
    const mode = input?.mode ?? "search";
    const question = mode === "quote" ? unwrapQuote(rawQuestion) : rawQuestion;
    if (
      question.length < 3 ||
      rawQuestion.length > 350 ||
      (mode !== "search" && mode !== "quote") ||
      (candidateId !== undefined &&
        (typeof candidateId !== "string" || !candidateUuid.test(candidateId)))
    ) {
      return context.json(
        {
          error:
            "Escribe una pregunta de 3 a 350 caracteres y elige una candidatura válida.",
        },
        400,
      );
    }

    const wordCount = question.split(/\s+/).length;
    if (mode === "quote" && (wordCount < 3 || wordCount > 24)) {
      return context.json({ error: "Copia una cita de 3 a 24 palabras." }, 400);
    }

    const bindings = context.env;
    if (!bindings?.SUPABASE_URL || !bindings.SUPABASE_PUBLISHABLE_KEY) {
      return context.json(
        { error: "El catálogo remoto todavía no está disponible." },
        503,
      );
    }

    const retrieval = createWorkerRetrieval(
      bindings.SUPABASE_URL,
      bindings.SUPABASE_PUBLISHABLE_KEY,
      bindings.AI,
    );
    try {
      if (bindings.CHAT_LIMIT) {
        const limit = await bindings.CHAT_LIMIT.limit({
          key: context.req.header("cf-connecting-ip") ?? "guest",
        });
        if (!limit.success)
          return context.json(
            {
              error:
                "Has enviado varias consultas seguidas. Espera un minuto y vuelve a intentarlo.",
            },
            429,
          );
      }
      const result =
        mode === "quote"
          ? await consultElectoralPlans(
              () => retrieval.findQuote(question, candidateId),
              (passage) => verifyLiteralQuote(question, passage),
            )
          : await consultElectoralPlans(
              () => retrieval.search(question, candidateId),
              verifyProvenance,
            );
      return context.json(result);
    } catch {
      return context.json(
        { error: "No pudimos consultar los documentos. Inténtalo de nuevo." },
        502,
      );
    }
  },
);

export default app;
