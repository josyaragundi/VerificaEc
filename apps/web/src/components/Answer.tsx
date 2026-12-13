import { useState } from "react";
import { verdictText } from "@/lib/semantic";
import {
  answerGroups,
  citations,
  copyText,
  type Reply,
  type Turn,
} from "@/lib/response";
import { Icon, Mark } from "./Icons";

function Evidence({ reply }: { reply: Reply }) {
  const indices = citations(reply);
  if (!indices.length) return null;
  const expanded = reply.mode === "extract";
  return (
    <details className="sources" open={expanded}>
      <summary>
        <Icon name="book" />
        {expanded ? "Texto original" : "Ver fuentes"}{" "}
        <span className="source-count">{indices.length}</span>
        <Icon name="down" size={14} />
      </summary>
      <div className="passages">
        {indices.map((idx, i) => {
          const passage = reply.passages[idx];
          const quote = reply.points.find((p) => p.source === idx)?.quote;
          const at = quote ? passage.excerpt.indexOf(quote) : -1;
          return (
            <div className="source" key={idx}>
              <div className="source-name">
                {i + 1}. {passage.theme ?? passage.candidate}
              </div>
              <div className="source-place">
                {passage.theme ? passage.candidate + " · " : ""}
                {passage.office} · {passage.jurisdiction}
              </div>
              {reply.verdicts && (
                <strong className="relation">
                  {verdictText[reply.verdicts[idx]]}
                </strong>
              )}
              <blockquote>
                «
                {quote && at >= 0 ? (
                  <>
                    {passage.excerpt.slice(0, at)}
                    <mark>{quote}</mark>
                    {passage.excerpt.slice(at + quote.length)}
                  </>
                ) : (
                  passage.excerpt
                )}
                »
              </blockquote>
              <a
                className="external"
                target="_blank"
                rel="noreferrer"
                href={passage.sourceUrl}
              >
                Plan oficial del CNE · página {passage.page}
                <Icon name="outward" size={15} />
              </a>
            </div>
          );
        })}
      </div>
    </details>
  );
}

export function Answer({
  turn,
  last,
  progress,
  onAsk,
  onRetry,
}: {
  turn: Turn;
  last: boolean;
  progress: string;
  onAsk: (text: string) => void;
  onRetry: () => void;
}) {
  const [copy, setCopy] = useState("");
  const { reply, error } = turn;
  const label =
    turn.mode === "chat"
      ? ""
      : turn.mode === "quote"
        ? "Cita literal"
        : "Contraste de afirmación";
  const badge = [label, turn.candidate].filter(Boolean).join(" · ");
  async function copyAnswer() {
    if (!reply) return;
    try {
      await navigator.clipboard.writeText(copyText(reply));
      setCopy("Copiado");
    } catch {
      setCopy("Selecciona el texto para copiarlo");
    }
    setTimeout(() => setCopy(""), 2400);
  }
  return (
    <article className="turn" id={"turn-" + turn.id} tabIndex={-1}>
      <div className="user-message">
        {badge && <small>{badge}</small>}
        {turn.question}
      </div>
      <div className="assistant">
        <div className="identity">
          <Mark />
          VerificaEC
          {reply?.mode === "ai" && (
            <span className="ai-label">Síntesis con IA</span>
          )}
        </div>
        {!reply && !error && (
          <div className="working" role="status">
            <i />
            {progress || "Consultando los planes…"}
          </div>
        )}
        {error && (
          <div role="status">
            <p>{error}</p>
            {last && (
              <button className="action" onClick={onRetry}>
                <Icon name="retry" />
                Volver a intentar
              </button>
            )}
          </div>
        )}
        {reply && (
          <>
            {reply.lead && <p className="answer-point">{reply.lead}</p>}
            {answerGroups(reply).map(({ candidate, points }) => (
              <section className="answer-group" key={candidate}>
                <h3>{candidate}</h3>
                <ul className="answer-measures">
                  {points.map(({ source, text }, i) => (
                    <li key={source.sourceUrl + ":" + i}>
                      {source.theme && (
                        <strong className="answer-theme">{source.theme}</strong>
                      )}
                      <span>{text} </span>
                      <a
                        className="cite"
                        href={source.sourceUrl}
                        target="_blank"
                        rel="noreferrer"
                        title={`${source.office} · ${source.jurisdiction} · Página ${source.page}`}
                        aria-label={`Plan de ${source.candidate}, página ${source.page}`}
                      >
                        p. {source.page}
                        <Icon name="outward" size={12} />
                      </a>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
            {reply.message && <p className="message">{reply.message}</p>}
            {reply.verdicts && (
              <p className="fine-print">
                Contraste experimental de cada fragmento. Revisa el contexto en
                el PDF.
              </p>
            )}
            <div className="answer-tools">
              <Evidence reply={reply} />
              {reply.passages.length > 0 && (
                <button
                  className="action copy"
                  onClick={copyAnswer}
                  aria-label="Copiar respuesta con fuentes"
                  title="Copiar con fuentes"
                >
                  <Icon
                    name={copy === "Copiado" ? "check" : "copy"}
                    size={16}
                  />
                  <span role="status">{copy}</span>
                </button>
              )}
            </div>
            {last && reply.suggestions.length > 0 && (
              <div
                className="suggestions followups"
                aria-label="Continuar la conversación"
              >
                {reply.suggestions.map((s) => (
                  <button key={s} onClick={() => onAsk(s)}>
                    {s}
                    <Icon name="arrow" size={14} />
                  </button>
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </article>
  );
}
