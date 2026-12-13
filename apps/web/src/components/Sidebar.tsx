import { useEffect, useRef, useState } from "react";
import { Icon, Mark } from "./Icons";
import { Modal } from "./Modal";
import type { Turn } from "@/lib/response";
import { filterChats, type SavedChat } from "@/lib/history";
import type { useHistory } from "@/lib/useHistory";

type SidebarProps = {
  open: boolean;
  close: () => void;
  history: ReturnType<typeof useHistory>;
  onNavigate: (chatId?: string) => void;
  onCatalog: () => void;
  onGuide: () => void;
  turns: Turn[];
  onJump: (id: string) => void;
  onPrivacy: () => void;
  onCompare: () => void;
  loggedIn: boolean;
  count: number;
  pending: boolean;
};
function group(date: string) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const time = Date.parse(date);
  if (time >= +today) return "Hoy";
  today.setDate(today.getDate() - 1);
  return time >= +today ? "Ayer" : "Anteriores";
}
export function Sidebar({
  open,
  close,
  history: h,
  onNavigate,
  onCatalog,
  onGuide,
  turns,
  onJump,
  onPrivacy,
  onCompare,
  loggedIn,
  count,
  pending,
}: SidebarProps) {
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState<SavedChat>();
  const [title, setTitle] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [failed, setFailed] = useState(false);
  const drawer = useRef<HTMLDialogElement>(null);
  const [mobile, setMobile] = useState(
    () => matchMedia("(max-width: 850px)").matches,
  );
  useEffect(() => {
    const mq = matchMedia("(max-width: 850px)");
    const change = () => {
      setMobile(mq.matches);
      close();
    };
    mq.addEventListener("change", change);
    return () => mq.removeEventListener("change", change);
  }, [close]);
  useEffect(() => {
    if (!mobile) return;
    if (open) drawer.current?.showModal();
    else drawer.current?.close();
  }, [open, mobile]);
  const chats = filterChats(h.chats, query);
  const action = (fn: () => void) => () => {
    close();
    fn();
  };
  const editingModal = editing && (
    <Modal
      title={deleting ? "¿Eliminar este chat?" : "Editar conversación"}
      close={() => setEditing(undefined)}
    >
      {deleting ? (
        <p>
          Se eliminarán «{editing.title}», sus mensajes y sus citas de tu
          historial. Esta acción no se puede deshacer.
        </p>
      ) : (
        <form
          className="access-form"
          id="rename-chat"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <label>
            Nombre del chat
            <input
              autoFocus
              maxLength={100}
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </label>
        </form>
      )}
      {failed && (
        <p role="alert">No pude actualizar el chat. Vuelve a intentarlo.</p>
      )}
      <div className="edit-row">
        <button
          className={deleting ? "secondary" : "danger-link"}
          disabled={h.busy}
          onClick={() => setDeleting(!deleting)}
        >
          {!deleting && <Icon name="trash" />}
          {deleting ? "Cancelar" : "Eliminar"}
        </button>
        {deleting ? (
          <button
            className="primary danger"
            disabled={h.busy}
            onClick={() => void submit()}
          >
            Eliminar chat
          </button>
        ) : (
          <button
            className="primary"
            type="submit"
            form="rename-chat"
            disabled={!title.trim() || h.busy}
          >
            Guardar nombre
          </button>
        )}
      </div>
    </Modal>
  );
  async function submit() {
    if (!editing || (!deleting && !title.trim())) return;
    if (await h.edit(editing.id, deleting ? null : title.trim()))
      setEditing(undefined);
    else setFailed(true);
  }
  const content = (
    <>
      <div className="side-head">
        <div className="brand">
          <Mark />
          <span>
            Verifica<span>EC</span>
          </span>
        </div>
        {mobile && (
          <button onClick={close} aria-label="Cerrar menú">
            <Icon name="close" size={21} />
          </button>
        )}
      </div>
      <button
        className="primary new-thread"
        disabled={h.busy}
        onClick={action(() => onNavigate())}
      >
        <Icon name="add" size={20} />
        Nuevo chat
      </button>
      <nav aria-label="Herramientas">
        <button onClick={action(onCatalog)} disabled={!count}>
          <Icon name="book" size={19} />
          Planes de trabajo
          {count > 0 && <span className="counter">{count}</span>}
        </button>
        <button
          onClick={action(onCompare)}
          disabled={pending || h.busy || count < 2}
        >
          <Icon name="compare" size={19} />
          Comparar propuestas
        </button>
      </nav>
      <div className="history-head">
        <h2>
          {loggedIn
            ? "Historial"
            : turns.length
              ? "En este chat"
              : "Chat temporal"}
        </h2>
        {loggedIn && (
          <button aria-label="Actualizar historial" onClick={h.refresh}>
            <Icon name="retry" size={16} />
          </button>
        )}
      </div>
      {!loggedIn ? (
        turns.length ? (
          <div className="history-list jump-list">
            {turns.map((turn, index) => (
              <button
                key={turn.id}
                title={turn.question}
                onClick={action(() => onJump(turn.id))}
              >
                <span>{index + 1}</span>
                <span>{turn.question}</span>
              </button>
            ))}
          </div>
        ) : (
          <div className="history-guest">
            <p>
              Puedes consultar sin cuenta. Para conservar una conversación,
              inicia sesión y elige «Guardar chat».
            </p>
          </div>
        )
      ) : (
        <>
          <label className="finder">
            <Icon name="search" />
            <input
              type="search"
              value={query}
              placeholder="Buscar chats"
              aria-label="Buscar chats por título"
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          <div className="history-list">
            {h.listError ? (
              <p role="status">
                No pude cargar tus chats.{" "}
                <button className="text-action" onClick={h.refresh}>
                  Reintentar
                </button>
              </p>
            ) : null}
            {!h.listError && !chats.length && (
              <p>
                {query
                  ? "Sin resultados para ese título."
                  : "Pulsa «Guardar chat» en tu primera conversación para verla aquí."}
              </p>
            )}
            {chats.map((chat, i) => (
              <div key={chat.id}>
                {(!i ||
                  group(chats[i - 1].updated_at) !==
                    group(chat.updated_at)) && (
                  <h3>{group(chat.updated_at)}</h3>
                )}
                <div
                  className={
                    "history-item" + (h.activeId === chat.id ? " selected" : "")
                  }
                >
                  <button
                    className="open-chat"
                    title={chat.title}
                    disabled={h.busy || pending}
                    onClick={action(() => onNavigate(chat.id))}
                  >
                    {chat.title}
                  </button>
                  <button
                    aria-label={"Editar o eliminar " + chat.title}
                    disabled={h.busy || pending}
                    onClick={() => {
                      setEditing(chat);
                      setTitle(chat.title);
                      setFailed(false);
                      setDeleting(false);
                    }}
                  >
                    <Icon name="more" size={19} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </>
      )}
      <nav className="side-bottom" aria-label="Información">
        <button onClick={action(onGuide)}>
          <Icon name="info" />
          Cómo funciona
        </button>
        <button onClick={action(onPrivacy)}>
          <Icon name="lock" />
          Privacidad y datos
        </button>
      </nav>
    </>
  );
  return (
    <>
      {mobile ? (
        <dialog
          ref={drawer}
          className="sidebar drawer"
          aria-label="Menú principal"
          onCancel={close}
          onClick={(e) => {
            if (
              e.target === e.currentTarget &&
              e.clientX > e.currentTarget.getBoundingClientRect().right
            )
              close();
          }}
        >
          {content}
        </dialog>
      ) : (
        <aside className="sidebar">{content}</aside>
      )}
      {editingModal}
    </>
  );
}
