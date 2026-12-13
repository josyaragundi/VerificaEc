import { useEffect, useRef, useState } from "react";
import type {
  ChatContext,
  ChatReply,
  ConsultationResult,
  ElectoralCandidate,
} from "@verifica-ec/shared";
import type { Verdict } from "@/lib/semantic";
import {
  checkReply,
  citations,
  pageRanges,
  type Mode,
  type Reply,
  type Turn,
} from "@/lib/response";
import { Answer } from "@/components/Answer";
import { Icon, type Glyph } from "@/components/Icons";
import { AccountDialog, useAccess } from "@/components/Account";
import { Modal } from "@/components/Modal";
import { PlanCatalog, Guide } from "@/components/Plans";
import { coverage, loadCatalog, normalizeText } from "@/lib/catalog";
import { Sidebar } from "@/components/Sidebar";
import { useHistory } from "@/lib/useHistory";
import { Riverfront } from "@/components/Riverfront";

const options: { id: Mode; label: string; icon: Glyph; placeholder: string }[] =
  [
    {
      id: "chat",
      label: "Preguntar",
      icon: "chat",
      placeholder: "Pregunta por un tema o una candidatura…",
    },
    {
      id: "quote",
      label: "Verificar cita",
      icon: "quote",
      placeholder: "Pega la frase exacta del plan…",
    },
    {
      id: "claim",
      label: "Contrastar afirmación",
      icon: "shield",
      placeholder: "Escribe la afirmación que quieres comprobar…",
    },
  ];
const examples: [Glyph, string, string][] = [
  ["water", "Inundaciones", "¿Qué proponen para prevenir inundaciones?"],
  ["work", "Empleo juvenil", "¿Qué medidas proponen para el empleo juvenil?"],
  ["bus", "Transporte", "¿Cómo mejorarían el transporte público?"],
  ["shield", "Seguridad", "¿Qué proponen sobre seguridad ciudadana?"],
];

export default function App() {
  const access = useAccess();
  return (
    <>
      <Workspace key={access.version} access={access} />
      {access.open && <AccountDialog access={access} />}
    </>
  );
}

function Workspace({ access }: { access: ReturnType<typeof useAccess> }) {
  const [menu, setMenu] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [privacy, setPrivacy] = useState(false);
  const [compare, setCompare] = useState(false);
  const [first, setFirst] = useState("");
  const [second, setSecond] = useState("");
  const [topic, setTopic] = useState("");
  const [candidates, setCandidates] = useState<ElectoralCandidate[]>([]);
  const [catalog, setCatalog] = useState<"loading" | "error" | "ready">(
    "loading",
  );
  const [refresh, setRefresh] = useState(0);
  const [question, setQuestion] = useState("");
  const [mode, setMode] = useState<Mode>("chat");
  const [candidateId, setCandidateId] = useState("");
  const [turns, setTurns] = useState<Turn[]>([]);
  const [pending, setPending] = useState(false);
  const [progress, setProgress] = useState("");
  const [showPlans, setShowPlans] = useState(false);
  const [guide, setGuide] = useState(false);
  const [nextChat, setNextChat] = useState<string | null>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const log = useRef<HTMLDivElement>(null);
  const context = useRef<ChatContext | undefined>(undefined);
  const worker = useRef<Worker | null>(null);
  const current = useRef<AbortController | null>(null);
  const history = useHistory(access.account, turns, restore);
  const active = turns.length > 0;
  const selected = candidates.find((c) => c.id === candidateId);
  const choice = options.find((o) => o.id === mode)!;
  const enabled = catalog === "ready" && candidates.length > 0;
  const count = question.trim() ? question.trim().split(/\s+/).length : 0;
  const invalid =
    mode === "chat"
      ? question.trim().length < 2
      : count < 3 || (mode === "quote" && count > 24);
  const { plans: planCount } = coverage(candidates);
  useEffect(() => {
    const controller = new AbortController();
    loadCatalog(controller.signal)
      .then((rows) => {
        if (!controller.signal.aborted) {
          setCandidates(rows);
          setCatalog("ready");
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setCatalog("error");
      });
    return () => controller.abort();
  }, [refresh]);

  useEffect(
    () => () => {
      current.current?.abort();
      worker.current?.terminate();
    },
    [],
  );
  useEffect(() => {
    if (!log.current) return;
    const latest = log.current.lastElementChild;
    if (latest)
      log.current.scrollTop = Math.min(
        log.current.scrollHeight,
        latest.getBoundingClientRect().top -
          log.current.getBoundingClientRect().top +
          log.current.scrollTop -
          20,
      );
    if (!pending && window.matchMedia("(pointer:fine)").matches)
      field.current?.focus({ preventScroll: true });
  }, [turns, pending]);
  useEffect(() => {
    const input = field.current;
    if (!input || CSS.supports("field-sizing", "content")) return;
    const fit = () => {
      input.style.height = "auto";
      input.style.height = input.scrollHeight + "px";
    };
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, [question, active, mode]);

  function compareClaim(
    claim: string,
    excerpts: string[],
    signal: AbortSignal,
  ) {
    return new Promise<Verdict[]>((resolve, reject) => {
      setProgress("Preparando el modelo…");
      worker.current ??= new Worker(
        new URL("./lib/verifier.worker.ts", import.meta.url),
        { type: "module" },
      );
      const verifier = worker.current;
      const cleanup = () => {
        clearTimeout(timer);
        signal.removeEventListener("abort", stop);
        verifier.onmessage = null;
        verifier.onerror = null;
      };
      const stop = () => {
        cleanup();
        verifier.terminate();
        worker.current = null;
        reject(new Error("Análisis interrumpido"));
      };
      const timer = setTimeout(stop, 180000);
      signal.addEventListener("abort", stop, { once: true });
      verifier.onerror = stop;
      verifier.onmessage = ({ data }) => {
        if (data.status) setProgress(data.status);
        else if (data.failed) stop();
        else {
          cleanup();
          resolve(data.verdicts);
        }
      };
      verifier.postMessage({ claim, excerpts });
    });
  }
  function restore(items: Turn[]) {
    current.current?.abort();
    current.current = null;
    const last = items.at(-1);
    context.current = last?.context;
    setTurns(items);
    setMode(last?.mode ?? "chat");
    setCandidateId(last?.candidateId ?? "");
    setQuestion("");
    setProgress("");
    setPending(false);
    field.current?.focus();
  }
  function switchChat(id: string) {
    setNextChat(null);
    if (id) {
      void history.open(id);
      return;
    }
    setFirst("");
    setSecond("");
    setTopic("");
    history.reset();
    restore([]);
  }
  function requestChat(id = "") {
    if (id && id === history.activeId) return;
    if (
      question.trim() ||
      pending ||
      history.canSave ||
      (active && !history.activeId)
    ) {
      setNextChat(id);
      return;
    }
    switchChat(id);
  }
  function focusQuestion() {
    requestAnimationFrame(() => field.current?.focus({ preventScroll: true }));
  }
  function jumpToTurn(id: string) {
    requestAnimationFrame(() => {
      const turn = document.getElementById("turn-" + id);
      turn?.focus({ preventScroll: true });
      turn?.scrollIntoView({ block: "start", behavior: "instant" });
    });
  }
  function selectCandidate(id: string) {
    setCandidateId(id);
    if (context.current)
      context.current = {
        ...context.current,
        ids: id ? [id] : [],
        area: undefined,
        order: [],
      };
  }
  async function send(raw: string, kind: Mode = mode, retry?: Turn) {
    const input = raw.trim();
    if (!enabled || current.current || history.busy || !input) return;
    const id = crypto.randomUUID();
    const controller = new AbortController();
    current.current = controller;
    setPending(true);
    setProgress("");
    const turn: Turn = {
      id,
      question: input,
      mode: kind,
      candidate: selected?.name,
      candidateId,
    };
    setTurns((prev) => [...prev.filter((item) => item.id !== retry?.id), turn]);
    setQuestion("");
    const timeout = setTimeout(() => controller.abort("timeout"), 40000);
    const update = (result: Partial<Turn>) =>
      setTurns((prev) =>
        prev.map((t) =>
          t.id === id ? { ...turn, context: context.current, ...result } : t,
        ),
      );
    const wait = setTimeout(() => {
      if (kind === "chat")
        setProgress("Preparando la respuesta con sus fuentes…");
    }, 1600);
    try {
      const previous = turns.at(-1);
      if (
        kind === "chat" &&
        previous?.reply?.passages.length &&
        previous.candidate === selected?.name &&
        /^(ver fuentes|dame las fuentes|en que pagina|en que pagina esta|de donde sacaste eso|donde lo dice|muestrame las fuentes|cual es la fuente|dame el enlace)$/.test(
          normalizeText(input)
            .replace(/[¿?¡!.]/g, "")
            .trim(),
        )
      ) {
        const reply = previous.reply;
        update({
          reply: {
            mode: "extract",
            message:
              "Estas son las fuentes de mi respuesta anterior. Abre la página para leer el contexto completo.",
            passages: citations(reply).map((i) => reply.passages[i]),
            points: [],
            suggestions: [],
          },
        });
        return;
      }
      const response = await fetch(
        kind === "chat" ? "/api/chat" : "/api/consult",
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          signal: controller.signal,
          body: JSON.stringify({
            question: input,
            candidateId: candidateId || undefined,
            ...(kind === "chat"
              ? { context: context.current }
              : { mode: kind === "quote" ? "quote" : "search" }),
          }),
        },
      );
      const result = (await response.json()) as ConsultationResult & {
        error?: string;
      };
      clearTimeout(timeout);
      clearTimeout(wait);
      if (current.current !== controller) return;
      if (!response.ok) {
        update({ error: result.error || "La consulta no respondió." });
        return;
      }
      let reply: Reply;
      if (kind === "chat") {
        reply = result as ChatReply;
        if (reply.context) context.current = reply.context;
      } else {
        let verdicts: Verdict[] | undefined;
        if (kind === "claim" && result.passages.length) {
          try {
            verdicts = await compareClaim(
              input,
              result.passages.map((p) => p.excerpt),
              controller.signal,
            );
          } catch {
            verdicts = undefined;
          }
        }
        reply = checkReply(kind, result, verdicts);
      }
      update({ reply });
    } catch {
      update({
        error:
          controller.signal.aborted && controller.signal.reason !== "timeout"
            ? "Consulta detenida."
            : "No pude completar la consulta. Comprueba tu conexión y vuelve a intentarlo.",
      });
    } finally {
      clearTimeout(timeout);
      clearTimeout(wait);
      if (current.current === controller) {
        current.current = null;
        setPending(false);
        setProgress("");
      }
    }
  }
  return (
    <div className={"workspace" + (collapsed ? " collapsed" : "")}>
      <Sidebar
        history={history}
        loggedIn={!!access.account}
        pending={pending}
        count={planCount}
        onCatalog={() => setShowPlans(true)}
        onGuide={() => setGuide(true)}
        onJump={jumpToTurn}
        turns={turns}
        onNavigate={requestChat}
        onPrivacy={() => setPrivacy(true)}
        open={menu}
        close={() => setMenu(false)}
        onCompare={() => {
          setFirst(selected?.id ?? "");
          setSecond("");
          setTopic("");
          setCompare(true);
        }}
      />
      <div className={"shell" + (active ? " chatting" : "")}>
        <header className="topbar">
          <div className="location">
            <button
              className="menu-toggle"
              aria-label="Abrir menú"
              onClick={() => setMenu(true)}
            >
              <Icon name="menu" size={22} />
            </button>
            <button
              className="panel-toggle"
              aria-label={collapsed ? "Mostrar panel" : "Ocultar panel"}
              onClick={() => setCollapsed(!collapsed)}
            >
              <Icon name="panel" size={19} />
            </button>
            <span className="mobile-wordmark">
              Verifica<strong>EC</strong>
            </span>
            <span className="place">
              {history.title || (
                <>
                  <Icon name="pin" size={16} />
                  Guayas <span>·</span> Seccionales 2027
                </>
              )}
            </span>
          </div>
          <div className="top-actions">
            {active && (
              <button
                className="save-chat"
                disabled={pending || history.busy || !history.canSave}
                onClick={() =>
                  access.account ? void history.save() : access.show(true)
                }
              >
                <Icon
                  name={history.activeId && !history.canSave ? "check" : "save"}
                  size={16}
                />
                {history.status === "saving"
                  ? "Guardando…"
                  : history.activeId && !history.canSave
                    ? "Guardado"
                    : history.activeId
                      ? "Reintentar"
                      : "Guardar chat"}
              </button>
            )}
            <button
              className={"account-trigger" + (access.account ? " signed" : "")}
              onClick={() => access.show(active || !!question.trim())}
              aria-label={access.account ? "Mi cuenta" : "Iniciar sesión"}
              disabled={!access.authReady}
            >
              {!access.authReady ? (
                <span> Cargando…</span>
              ) : access.account ? (
                <>
                  <span>
                    {access.account.email.charAt(0).toUpperCase() || "V"}
                  </span>
                  <span>Mi cuenta</span>
                </>
              ) : (
                <>
                  <Icon name="profile" size={17} />
                  <span>Iniciar sesión</span>
                </>
              )}
            </button>
          </div>
        </header>
        {(history.error || history.status === "loading") && (
          <div className="status-line" role="status">
            {history.error || "Abriendo conversación…"}
          </div>
        )}
        <main className="chat-main">
          {!active ? (
            <section className="welcome">
              <Riverfront />
              {mode === "chat" ? (
                <>
                  <h1>
                    ¿Qué proponen en <em>Guayas?</em>
                  </h1>
                  <p>
                    Consulta y compara las propuestas electorales con fuentes
                    del CNE.
                  </p>
                </>
              ) : mode === "quote" ? (
                <>
                  <h1>
                    ¿Dónde aparece <em>esta cita?</em>
                  </h1>
                  <p>
                    Busca la frase exacta en las páginas seleccionadas de los
                    planes.
                  </p>
                </>
              ) : (
                <>
                  <h1>
                    ¿Qué dice <em>la evidencia?</em>
                  </h1>
                  <p>
                    Contrasta una afirmación con los fragmentos de los planes.
                  </p>
                </>
              )}
            </section>
          ) : (
            <div
              className="thread"
              ref={log}
              role="log"
              aria-label="Conversación con VerificaEC"
              aria-live="polite"
            >
              {turns.map((turn, i) => (
                <Answer
                  key={turn.id}
                  turn={turn}
                  last={i === turns.length - 1 && !pending}
                  progress={progress}
                  onAsk={(s) => {
                    setMode("chat");
                    void send(s, "chat");
                  }}
                  onRetry={() => {
                    setMode(turn.mode);
                    void send(turn.question, turn.mode, turn);
                  }}
                />
              ))}
            </div>
          )}
          <div className="compose-wrap">
            <div
              className="mode-choices"
              role="group"
              aria-label="Tipo de consulta"
            >
              {options.map((o) => (
                <button
                  type="button"
                  key={o.id}
                  disabled={pending || history.busy}
                  aria-label={o.label}
                  aria-pressed={o.id === mode}
                  onClick={() => {
                    setMode(o.id);
                    focusQuestion();
                  }}
                >
                  <Icon name={o.icon} size={16} />
                  {o.id === "claim" ? (
                    <>
                      Contrastar<span className="long-mode"> afirmación</span>
                    </>
                  ) : (
                    o.label
                  )}
                </button>
              ))}
            </div>
            <form
              className="composer"
              aria-label="Conversar con VerificaEC"
              onSubmit={(e) => {
                e.preventDefault();
                if (!invalid) void send(question);
              }}
            >
              <textarea
                rows={1}
                maxLength={350}
                ref={field}
                value={question}
                aria-label={
                  mode === "chat"
                    ? "Pregunta"
                    : mode === "quote"
                      ? "Cita literal"
                      : "Afirmación"
                }
                placeholder={
                  active && mode === "chat"
                    ? "Haz otra pregunta…"
                    : choice.placeholder
                }
                onChange={(e) => setQuestion(e.target.value)}
                onKeyDown={(e) => {
                  if (
                    e.key === "Enter" &&
                    !e.shiftKey &&
                    !e.nativeEvent.isComposing
                  ) {
                    e.preventDefault();
                    e.currentTarget.form?.requestSubmit();
                  }
                }}
              />
              <div className="controls">
                <label className="picker picker-person">
                  <Icon name="people" />
                  <span>{selected?.name ?? "Todas las candidaturas"}</span>
                  <Icon name="down" size={14} />
                  <select
                    aria-label="Candidatura"
                    value={candidateId}
                    disabled={pending || !enabled}
                    onChange={(e) => selectCandidate(e.target.value)}
                  >
                    <option value="">Todas las candidaturas</option>
                    {candidates.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} · {c.office}, {c.jurisdiction}
                      </option>
                    ))}
                  </select>
                </label>
                {selected && (
                  <button
                    type="button"
                    className="clear-person"
                    aria-label="Quitar filtro de candidatura"
                    title="Quitar filtro de candidatura"
                    disabled={pending || history.busy}
                    onClick={() => {
                      selectCandidate("");
                      focusQuestion();
                    }}
                  >
                    <Icon name="close" size={16} />
                  </button>
                )}
                {pending ? (
                  <button
                    className="send"
                    type="button"
                    aria-label="Detener respuesta"
                    onClick={() => current.current?.abort()}
                  >
                    <span className="stop" />
                  </button>
                ) : (
                  <button
                    className="send"
                    type="submit"
                    disabled={!enabled || invalid || history.busy}
                    aria-label="Enviar mensaje"
                    title="Enviar mensaje"
                  >
                    <Icon name="send" size={23} />
                  </button>
                )}
              </div>
            </form>
            <div className="notice" role="status">
              {catalog === "loading" ? (
                "Cargando los planes…"
              ) : !enabled ? (
                <span>
                  El catálogo no está disponible.{" "}
                  <button
                    className="underline"
                    onClick={() => {
                      setCatalog("loading");
                      setRefresh((n) => n + 1);
                    }}
                  >
                    Reintentar
                  </button>
                </span>
              ) : null}
              {mode === "claim" && (
                <p>
                  Escribe al menos 3 palabras. El análisis experimental descarga
                  unos 142 MB la primera vez que hay evidencia.
                </p>
              )}
              {mode === "quote" && (
                <p>
                  {count > 24
                    ? "Acorta la cita a 24 palabras o menos."
                    : count + " de 24 palabras · Mínimo 3."}{" "}
                  Conserva las tildes y la puntuación originales.
                </p>
              )}
              {question.length >= 315 && (
                <p>{question.length} de 350 caracteres</p>
              )}
              {selected &&
                selected.plans.map((p) => (
                  <p key={p.sourceUrl}>
                    Páginas {pageRanges(p.pages)} ·{" "}
                    <a target="_blank" rel="noreferrer" href={p.sourceUrl}>
                      Abrir plan completo
                    </a>
                  </p>
                ))}
            </div>
            {!active && mode === "chat" && (
              <div
                className="suggestions starters"
                aria-label="Preguntas sugeridas"
              >
                {examples.map(([icon, label, prompt]) => (
                  <button
                    key={icon}
                    disabled={!enabled || history.busy}
                    title={prompt}
                    onClick={() => void send(prompt)}
                  >
                    <span className={"topic-icon " + icon}>
                      <Icon name={icon} size={19} />
                    </span>
                    {label}
                    <Icon name="outward" size={14} />
                  </button>
                ))}
              </div>
            )}
          </div>
        </main>
        <footer>
          {active && (
            <span>
              {history.activeId
                ? "Este chat se guarda en tu cuenta. "
                : "Chat temporal hasta que elijas guardarlo. "}
            </span>
          )}
          <span>VerificaEC es independiente y no está afiliado al CNE.</span>
        </footer>
        {nextChat !== null && (
          <Modal
            title={nextChat ? "¿Abrir otro chat?" : "¿Empezar un nuevo chat?"}
            close={() => setNextChat(null)}
          >
            <p>
              {active && !history.activeId
                ? "Si continúas, perderás esta conversación temporal. Para conservarla, cancela y elige «Guardar chat»."
                : history.canSave || pending
                  ? "Si continúas, perderás los mensajes que aún no se han guardado."
                  : "Si continúas, perderás el texto que aún no has enviado."}
            </p>
            <div className="edit-row leave-chat">
              <button
                className="secondary"
                data-initial-focus=""
                onClick={() => setNextChat(null)}
              >
                Cancelar
              </button>
              <button
                className="primary danger"
                disabled={history.busy}
                onClick={() => switchChat(nextChat)}
              >
                Descartar y continuar
              </button>
            </div>
          </Modal>
        )}
        {showPlans && (
          <PlanCatalog
            candidates={candidates}
            close={() => setShowPlans(false)}
            selectedId={candidateId}
            busy={pending || history.busy}
            onSelect={(id) => {
              selectCandidate(id);
              setShowPlans(false);
              focusQuestion();
            }}
          />
        )}
        {guide && (
          <Guide candidates={candidates} close={() => setGuide(false)} />
        )}
        {privacy && (
          <Modal title="Privacidad y datos" close={() => setPrivacy(false)}>
            <p>
              <strong>Chat temporal.</strong> Puedes preguntar sin registrarte.
              Los chats temporales se pierden al recargar, abrir otro chat o
              cerrar la pestaña.
            </p>
            <p>
              <strong>Historial privado.</strong> Al pulsar «Guardar chat» con
              tu sesión iniciada, se guardan las preguntas, respuestas, contexto
              y citas en Supabase, incluidas las consultas posteriores de ese
              chat. Puedes eliminarlas desde el menú de la conversación.
            </p>
            <p>
              La sesión se mantiene en el navegador. Si compartes este
              dispositivo, cierra sesión al terminar.
            </p>
            <p>
              <strong>Procesamiento.</strong> Cloudflare y Supabase procesan las
              consultas para buscar información. En «Preguntar», Workers AI
              recibe la pregunta, el tema y fragmentos de los planes. El
              contraste experimental se ejecuta en tu dispositivo.
            </p>
            <p>
              Evita incluir datos personales. VerificaEC no utiliza tu historial
              para elaborar perfiles electorales ni entrenar modelos.
            </p>
            <p>
              <a
                className="external"
                href="/privacidad.html"
                target="_blank"
                rel="noreferrer"
              >
                Leer la política pública de privacidad
              </a>
            </p>
          </Modal>
        )}
        {compare && (
          <Modal title="Comparar propuestas" close={() => setCompare(false)}>
            <p>
              Elige dos candidaturas y un tema. Podrás revisar la pregunta antes
              de enviarla.
            </p>
            <form
              className="access-form"
              onSubmit={(e) => {
                e.preventDefault();
                const one = candidates.find((c) => c.id === first),
                  two = candidates.find((c) => c.id === second);
                if (!one || !two || first === second || !topic.trim()) return;
                setMode("chat");
                selectCandidate("");
                context.current = undefined;
                setQuestion(
                  "Compara a " +
                    one.name +
                    " y " +
                    two.name +
                    " sobre " +
                    topic.trim(),
                );
                setCompare(false);
                focusQuestion();
              }}
            >
              {["Primera candidatura", "Segunda candidatura"].map(
                (label, i) => (
                  <label key={label}>
                    {label}
                    <select
                      required
                      value={i ? second : first}
                      onChange={(e) =>
                        (i ? setSecond : setFirst)(e.target.value)
                      }
                    >
                      <option value="">Elige una candidatura</option>
                      {candidates.map((c) => (
                        <option
                          value={c.id}
                          key={c.id}
                          disabled={(i ? first : second) === c.id}
                        >
                          {c.name} · {c.office}, {c.jurisdiction}
                        </option>
                      ))}
                    </select>
                  </label>
                ),
              )}
              <label>
                Tema
                <input
                  required
                  maxLength={100}
                  value={topic}
                  onChange={(e) => setTopic(e.target.value)}
                  placeholder="Por ejemplo, transporte público"
                />
              </label>
              <button
                className="primary"
                disabled={!first || !second || !topic.trim()}
              >
                Preparar pregunta <Icon name="arrow" />
              </button>
            </form>
          </Modal>
        )}
      </div>
    </div>
  );
}
