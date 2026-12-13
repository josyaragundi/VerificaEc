import type { SupabaseClient } from "@supabase/supabase-js";
import type { Turn } from "./response";

export type SavedChat = { id: string; title: string; updated_at: string };
export type Account = {
  id: string;
  email: string;
  name?: string;
  isAdmin?: boolean;
  client: SupabaseClient;
};
type Message = {
  turn_id: string;
  role: string;
  content: string;
  snapshot: unknown;
};

// El historial es privado y editable por su dueño. Validarlo también al leer,
// en especial antes de dibujar enlaces o indexar los fragmentos de respaldo.
export function restoreTurns(rows: Message[]): Turn[] {
  const result: Turn[] = [];
  if (!rows.length || rows.length % 2) throw new Error("incomplete");
  for (let i = 0; i < rows.length; i += 2) {
    const q = rows[i],
      a = rows[i + 1];
    const turn = a.snapshot as Turn | null;
    const r = turn?.reply;
    if (
      !turn ||
      !r ||
      q.role !== "user" ||
      a.role !== "assistant" ||
      q.turn_id !== a.turn_id ||
      !["chat", "quote", "claim"].includes(turn.mode) ||
      (turn.candidate !== undefined && typeof turn.candidate !== "string") ||
      (turn.candidateId !== undefined &&
        typeof turn.candidateId !== "string") ||
      typeof r.message !== "string" ||
      (r.lead !== undefined && typeof r.lead !== "string") ||
      !Array.isArray(r.passages) ||
      !Array.isArray(r.points) ||
      !Array.isArray(r.suggestions) ||
      !r.suggestions.every((s) => typeof s === "string") ||
      !r.passages.every(
        (p) =>
          p &&
          [p.sourceUrl, p.excerpt, p.candidate, p.office, p.jurisdiction].every(
            (s) => typeof s === "string",
          ) &&
          (p.theme === undefined ||
            (typeof p.theme === "string" && p.theme.length <= 80)) &&
          Number.isSafeInteger(p.page) &&
          p.page > 0 &&
          /^https:\/\/backend-apps\.cne\.gob\.ec\/vi\/api\/Catalogos\/PlanTrabajo\/\d+\/\d+\/\d+#page=\d+$/.test(
            p.sourceUrl,
          ) &&
          p.sourceUrl.endsWith("#page=" + p.page),
      ) ||
      !r.points.every(
        (p) =>
          p &&
          Number.isInteger(p.source) &&
          !!r.passages[p.source] &&
          typeof p.text === "string" &&
          typeof p.quote === "string",
      ) ||
      (r.verdicts !== undefined &&
        (!Array.isArray(r.verdicts) ||
          !r.verdicts.every((v) =>
            ["supported", "contradicted", "insufficient_evidence"].includes(v),
          )))
    )
      throw new Error("invalid_snapshot");
    result.push({
      id: q.turn_id,
      question: q.content,
      mode: turn.mode,
      candidate: turn.candidate,
      candidateId: turn.candidateId,
      context: turn.context,
      reply: r,
    });
  }
  return result;
}

export async function listChats({ client, id }: Account) {
  const { data, error } = await client
    .from("conversations")
    .select("id,title,updated_at")
    .eq("user_id", id)
    .order("updated_at", { ascending: false })
    .limit(200);
  if (error) throw error;
  return data as SavedChat[];
}
export async function readChat({ client }: Account, id: string) {
  const { data, error } = await client
    .from("messages")
    .select("turn_id,role,content,snapshot")
    .eq("conversation_id", id)
    .order("position");
  if (error) throw error;
  return restoreTurns(data);
}
export async function saveTurns(
  account: Account,
  chatId: string,
  create: boolean,
  turns: Turn[],
) {
  const { error } = await account.client.rpc("save_chat_turns", {
    p_owner: account.id,
    p_chat: chatId,
    p_create: create,
    p_turns: turns,
  });
  if (error) throw error;
}
export async function editChat(
  account: Account,
  id: string,
  title: string | null,
) {
  const table = account.client.from("conversations");
  const action = title === null ? table.delete() : table.update({ title });
  const { error } = await action
    .eq("id", id)
    .eq("user_id", account.id)
    .select("id")
    .single();
  if (error) throw error;
}

export function filterChats(chats: SavedChat[], query: string) {
  const simplify = (s: string) =>
    s.toLocaleLowerCase("es").normalize("NFD").replace(/\p{M}/gu, "");
  const search = simplify(query.trim());
  return chats.filter((c) => simplify(c.title).includes(search));
}
