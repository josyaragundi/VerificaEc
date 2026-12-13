import { consultElectoralPlans } from "@verifica-ec/rag-engine";
import type { ChatReply, EvidencePassage } from "@verifica-ec/shared";
import { unwrapQuote, verifyLiteralQuote } from "@verifica-ec/verification";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { answerQuestion } from "./chat.ts";
import { createWorkerRetrieval } from "./retrieval.ts";

export type TelegramBindings = Partial<
  Pick<ReviewEnv, "AI" | "CHAT_LIMIT" | "TELEGRAM_CONTEXT">
> & {
  SUPABASE_URL?: string;
  SUPABASE_PUBLISHABLE_KEY?: string;
  TELEGRAM_WEBHOOK_SECRET?: string;
};

type TelegramUpdate = {
  update_id?: number;
  message?: {
    message_id?: number;
    from?: { is_bot?: boolean };
    chat?: { id?: number; type?: string };
    text?: string;
  };
};

type TelegramAnswer = Omit<ChatReply, "suggestions">;
type LinkButton = { text: string; url: string };

const webButton = {
  text: "Abrir VerificaEC",
  url: "https://verificaec-guayas.josyaragundip20.workers.dev/",
};
const help = [
  "VerificaEC consulta los planes electorales de Guayas con fuentes del CNE.",
  "Pregunta por una candidatura o un tema. Ejemplo: ¿Qué proponen para prevenir inundaciones en Durán?",
  "Para cotejar una frase de 3 a 24 palabras, escribe /cita seguido de la frase.",
  "Después de preguntar por una candidatura, puedes escribir «sobre seguridad». El contexto dura 45 minutos. Usa /start para reiniciarlo.",
  "Evita incluir datos personales.",
].join("\n\n");
const unavailable =
  "No pude consultar los planes en este momento. Inténtalo de nuevo en unos minutos.";
const secretPattern = /^[a-f0-9]{64}$/;

function matchesSecret(expected: string, supplied: string | undefined) {
  if (!supplied || !secretPattern.test(supplied)) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++)
    diff |= expected.charCodeAt(i) ^ supplied.charCodeAt(i);
  return diff === 0;
}

function compact(text: string, max: number) {
  const line = text.trim().replace(/\s+/g, " ");
  return line.length > max
    ? line.slice(0, max - 1).replace(/[\uD800-\uDBFF]$/u, "") + "…"
    : line;
}

function renderAnswer(answer: TelegramAnswer) {
  const candidateNames = new Set(answer.passages.map((p) => p.candidate));
  const singleCandidate =
    candidateNames.size === 1 ? answer.passages[0]?.candidate : undefined;
  const paragraphs = [
    compact(answer.lead ?? "", 400),
    compact(answer.message, 480),
  ].filter(Boolean);
  const references = new Map<string, { index: number; page: number }>();

  function cite(source: EvidencePassage | undefined, text?: string) {
    if (!source) return;
    let reference = references.get(source.sourceUrl);
    if (!reference) {
      reference = { index: references.size + 1, page: source.page };
      references.set(source.sourceUrl, reference);
    }
    const name = compact(source.candidate, 110);
    const evidence = compact(text ?? source.excerpt, 520);
    const citation = `[${reference.index}] pág. ${source.page}`;
    const point = evidence.charAt(0).toUpperCase() + evidence.slice(1);
    paragraphs.push(
      source.theme
        ? `${source.theme}\n${text ? point : "«" + evidence + "»"} (${citation})`
        : singleCandidate && text
          ? `• ${point} (${citation})`
          : `[${reference.index}] ${name} · pág. ${source.page}\n${evidence}`,
    );
  }

  if (answer.points.length) {
    if (singleCandidate) paragraphs.unshift(singleCandidate);
    for (const point of answer.points.slice(0, 5))
      cite(answer.passages[point.source], point.text);
  } else if (answer.mode === "extract") {
    const seen = new Set<string>();
    for (const source of answer.passages) {
      const key =
        source.theme ?? (singleCandidate ? source.sourceUrl : source.candidate);
      if (seen.has(key)) continue;
      cite(source);
      seen.add(key);
      if (seen.size >= (source.theme ? 5 : singleCandidate ? 2 : 4)) break;
    }
  }

  const links = Array.from(references, ([url, { index, page }]) => ({
    text: `[${index}] CNE · pág. ${page}`,
    url,
  }));
  return { text: paragraphs.join("\n\n") || unavailable, links };
}

export const telegram = new Hono<{ Bindings: TelegramBindings }>();

telegram.post(
  "/webhook",
  async (c, next) => {
    // Wrangler puede conservar un salto de línea cuando el secreto se carga
    // por stdin desde Windows PowerShell. El instalador genera únicamente
    // hexadecimal, por lo que quitar espacios externos no reduce la seguridad
    // y permite validar el secreto que ya quedó almacenado.
    const expected = c.env?.TELEGRAM_WEBHOOK_SECRET?.trim();
    if (!expected || !secretPattern.test(expected)) return c.body(null, 503);
    if (
      !matchesSecret(expected, c.req.header("X-Telegram-Bot-Api-Secret-Token"))
    )
      return c.body(null, 401);
    await next();
  },
  bodyLimit({ maxSize: 65_536, onError: (c) => c.body(null, 413) }),
  async (c) => {
    const update = await c.req.json<TelegramUpdate | null>().catch(() => null);
    if (!Number.isSafeInteger(update?.update_id)) return c.body(null, 400);

    const message = update?.message;
    const id = message?.chat?.id;
    if (
      message?.chat?.type !== "private" ||
      typeof id !== "number" ||
      !Number.isSafeInteger(id) ||
      id < 1 ||
      message.from?.is_bot
    )
      return c.body(null, 204);

    function reply(text: string, links: LinkButton[] = []) {
      // Telegram ejecuta sendMessage a partir de esta respuesta del webhook.
      return c.json({
        method: "sendMessage",
        chat_id: id,
        text,
        link_preview_options: { is_disabled: true },
        reply_markup: {
          inline_keyboard: [...links, webButton].map((link) => [link]),
        },
      });
    }

    try {
      const limit = await c.env.CHAT_LIMIT?.limit({ key: "telegram:" + id });
      if (limit && !limit.success) return c.body(null, 204);
      const text = typeof message.text === "string" ? message.text.trim() : "";
      if (!text)
        return reply(
          "Escribe tu consulta como un mensaje de texto. Usa /ayuda para ver ejemplos.",
        );
      if (text.length > 350)
        return reply("Escribe una consulta de hasta 350 caracteres.");
      const command = /^\/(\w+)(?:@\w+)?(?:\s|$)/.exec(text);
      const name = command?.[1].toLowerCase();
      const messageId = message.message_id;
      const session =
        typeof messageId === "number" &&
        Number.isSafeInteger(messageId) &&
        messageId > 0
          ? c.env.TELEGRAM_CONTEXT?.getByName(String(id))
          : undefined;
      if (name === "start") {
        if (session && messageId !== undefined)
          await session.remember(messageId, null);
        return reply(help);
      }
      if (name === "ayuda" || name === "help") return reply(help);
      if (name !== "cita" && text.startsWith("/"))
        return reply(
          "Comando desconocido. Usa /ayuda o envía tu pregunta en texto.",
        );
      const question = command
        ? unwrapQuote(text.slice(command[0].length))
        : text;
      if (name === "cita") {
        const words = question ? question.split(/\s+/).length : 0;
        if (words < 3 || words > 24)
          return reply(
            "Escribe /cita seguido de una frase exacta de 3 a 24 palabras.",
          );
      } else if (question.length < 2) {
        return reply("Escribe una pregunta de al menos 2 caracteres.");
      }

      const { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } = c.env;
      if (!SUPABASE_URL || !SUPABASE_PUBLISHABLE_KEY) return reply(unavailable);
      const retrieval = createWorkerRetrieval(
        SUPABASE_URL,
        SUPABASE_PUBLISHABLE_KEY,
        c.env.AI,
        AbortSignal.timeout(8000),
      );
      let answer: TelegramAnswer;
      if (name === "cita") {
        const { passages } = await consultElectoralPlans(
          () => retrieval.findQuote(question),
          (passage) => verifyLiteralQuote(question, passage),
        );
        answer = {
          mode: "extract",
          points: [],
          passages,
          message: passages.length
            ? "Encontré esta cita en las páginas revisadas del CNE."
            : "No encontré una coincidencia exacta en las páginas indexadas.",
        };
      } else {
        const context =
          session && messageId !== undefined
            ? await session.read(messageId)
            : undefined;
        if (
          !context &&
          /^(?:¿?y\s+)?(?:sobre|respecto a|en materia de)\s+\S/iu.test(question)
        )
          return reply(
            "¿De qué candidatura quieres consultar ese tema? Escribe su nombre junto con el tema.",
          );
        answer = await answerQuestion(
          question,
          undefined,
          context,
          retrieval,
          c.env.AI,
        );
        if (session && messageId !== undefined && answer.context)
          await session.remember(messageId, answer.context);
      }
      const rendered = renderAnswer(answer);
      return reply(rendered.text, rendered.links);
    } catch {
      return reply(unavailable);
    }
  },
);
