import { useEffect, useRef, useState } from "react";
import {
  editChat,
  listChats,
  readChat,
  saveTurns,
  type Account,
  type SavedChat,
} from "./history";
import type { Turn } from "./response";

export function useHistory(
  account: Account | undefined,
  turns: Turn[],
  restore: (turns: Turn[]) => void,
) {
  const [chats, setChats] = useState<SavedChat[]>([]);
  const [activeId, setActiveId] = useState("");
  const [status, setStatus] = useState<
    "idle" | "loading" | "saving" | "editing"
  >("idle");
  const [error, setError] = useState("");
  const [listError, setListError] = useState(false);
  const [retry, setRetry] = useState(0);
  const generation = useRef(0);
  const saved = useRef(new Set<string>());
  const draft = useRef("");
  const locked = useRef(false);
  const refresh = () => setRetry((n) => n + 1);
  const complete = turns.filter((t) => t.reply && !t.error);
  const dirty = complete.filter((t) => !saved.current.has(t.id));
  useEffect(() => {
    if (!account) return;
    let cancelled = false;
    listChats(account)
      .then((items) => {
        if (!cancelled) {
          setChats(items);
          setListError(false);
        }
      })
      .catch(() => {
        if (!cancelled) setListError(true);
      });
    return () => {
      cancelled = true;
    };
  }, [account, retry]);
  useEffect(
    () => () => {
      generation.current++;
    },
    [],
  );
  function reset() {
    generation.current++;
    setActiveId("");
    setStatus("idle");
    setError("");
    saved.current.clear();
    draft.current = "";
    locked.current = false;
  }
  async function open(id: string) {
    if (!account || locked.current || id === activeId) return;
    const op = ++generation.current;
    locked.current = true;
    setStatus("loading");
    setError("");
    try {
      const history = await readChat(account, id);
      if (op !== generation.current) return;
      saved.current = new Set(history.map((t) => t.id));
      draft.current = id;
      setActiveId(id);
      restore(history);
    } catch {
      if (op === generation.current)
        setError(
          "No pude abrir ese chat. Actualiza el historial e inténtalo de nuevo.",
        );
    } finally {
      if (op === generation.current) {
        locked.current = false;
        setStatus("idle");
      }
    }
  }
  async function save() {
    if (!account || locked.current || !dirty.length) return;
    const op = ++generation.current;
    locked.current = true;
    setStatus("saving");
    setError("");
    const id = (draft.current ||= crypto.randomUUID());
    try {
      await saveTurns(account, id, !activeId, dirty);
      if (op !== generation.current) return;
      for (const t of dirty) saved.current.add(t.id);
      setActiveId(id);
      refresh();
    } catch (e) {
      const message = (e as { message?: string }).message;
      if (op === generation.current)
        setError(
          message === "chat_limit" || complete.length > 100
            ? "Este chat admite 100 consultas. Inicia otro chat para continuar."
            : message === "history_limit"
              ? "Tienes 200 chats guardados. Elimina uno para guardar otro."
              : "No se guardaron los últimos mensajes. Reintenta antes de salir.",
        );
    } finally {
      if (op === generation.current) {
        locked.current = false;
        setStatus("idle");
      }
    }
  }
  useEffect(() => {
    if (activeId && dirty.length && !error && status === "idle") void save();
  }, [turns, status, activeId, error]);
  async function edit(id: string, title: string | null) {
    if (!account || locked.current) return false;
    const op = ++generation.current;
    locked.current = true;
    setStatus("editing");
    try {
      await editChat(account, id, title);
      if (op !== generation.current) return false;
      if (title === null && id === activeId) {
        reset();
        restore([]);
      }
      refresh();
      return true;
    } catch {
      return false;
    } finally {
      if (op === generation.current) {
        locked.current = false;
        setStatus("idle");
      }
    }
  }
  return {
    activeId,
    chats,
    status,
    listError,
    error,
    refresh,
    open,
    edit,
    save,
    reset,
    canSave: !!dirty.length,
    busy: status !== "idle",
    title: chats.find((c) => c.id === activeId)?.title,
  };
}
