import { useState } from "react";
import type { ElectoralCandidate } from "@verifica-ec/shared";
import { coverage, filterPlans, territory } from "@/lib/catalog";
import { pageRanges } from "@/lib/response";
import { Modal } from "./Modal";
import { Icon } from "./Icons";

type GuideProps = { candidates: ElectoralCandidate[]; close: () => void };

export function PlanCatalog({
  candidates,
  close,
  selectedId,
  onSelect,
  busy,
}: GuideProps & {
  selectedId: string;
  onSelect: (id: string) => void;
  busy: boolean;
}) {
  const [query, setQuery] = useState("");
  const [area, setArea] = useState("");
  const areas = [...new Set(candidates.map(territory))];
  const matches = filterPlans(candidates, query, area);
  const clear = () => {
    setQuery("");
    setArea("");
  };
  return (
    <Modal title="Planes de trabajo" close={close} className="plan-library">
      <p>
        Elige una candidatura para consultar su plan en el chat o abre el PDF
        oficial del CNE.
      </p>
      <label className="finder">
        <Icon name="search" size={19} />
        <input
          type="search"
          value={query}
          data-initial-focus=""
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Nombre, cargo o lugar"
          aria-label="Buscar en los planes"
        />
      </label>
      <div
        className="area-filter"
        role="group"
        aria-label="Filtrar por territorio"
      >
        {["", ...areas].map((key) => (
          <button
            key={key}
            aria-pressed={area === key}
            onClick={() => setArea(key)}
          >
            {key || "Todos"}
          </button>
        ))}
      </div>
      <div className="match-count">
        <span role="status">
          {matches.length} de {candidates.length} candidaturas
        </span>
        {(query || area) && (
          <button className="text-action" onClick={clear}>
            Limpiar filtros
          </button>
        )}
      </div>
      <div className="catalog-list" key={area + ":" + query}>
        {!matches.length && (
          <div className="empty-list">
            <Icon name="search" size={24} />
            <strong>Sin coincidencias</strong>
            <p>Prueba con un apellido o cambia el territorio.</p>
          </div>
        )}
        {matches.map((c) => (
          <div
            key={c.id}
            className={"plan-row" + (selectedId === c.id ? " chosen" : "")}
          >
            <button
              disabled={busy}
              aria-pressed={selectedId === c.id}
              aria-label={"Consultar el plan de " + c.name}
              onClick={() => onSelect(c.id)}
            >
              <strong>
                {c.name}
                {selectedId === c.id && <Icon name="check" />}
              </strong>
              <span>
                {c.office} · {c.jurisdiction}
              </span>
              <span className="included-pages">
                {c.plans
                  .map(
                    (p) =>
                      (p.pages.length === 1 ? "Pág. " : "Págs. ") +
                      pageRanges(p.pages),
                  )
                  .join(" · ")}
              </span>
            </button>
            <div className="pdf-links">
              {c.plans.map((p, i) => (
                <a
                  className="external"
                  href={p.sourceUrl}
                  key={p.sourceUrl}
                  target="_blank"
                  rel="noreferrer"
                  aria-label={
                    "Abrir PDF del CNE de " +
                    c.name +
                    (c.plans.length > 1 ? ", documento " + (i + 1) : "")
                  }
                >
                  PDF{c.plans.length > 1 ? " " + (i + 1) : ""}
                  <Icon name="outward" size={14} />
                </a>
              ))}
            </div>
          </div>
        ))}
      </div>
    </Modal>
  );
}

export function Guide({ candidates, close }: GuideProps) {
  const { plans, pages } = coverage(candidates);
  return (
    <Modal title="Cómo funciona" close={close} className="guide-dialog">
      <p>
        VerificaEC consulta secciones de los planes de trabajo publicados por el
        CNE para las elecciones seccionales de 2027 en Guayas.
      </p>
      {plans > 0 && (
        <div className="guide-stats">
          <div>
            <strong>{plans}</strong> planes de trabajo
          </div>
          <div>
            <strong>{pages}</strong> páginas seleccionadas
          </div>
        </div>
      )}
      <div className="guide-item">
        <Icon name="chat" size={20} />
        <div>
          <h3>Preguntar</h3>
          <p>
            Escribe un tema o compara propuestas. La IA puede equivocarse. Abre
            «Ver fuentes» para cotejar cada respuesta con el texto y la página
            del PDF.
          </p>
        </div>
      </div>
      <div className="guide-item">
        <Icon name="quote" size={20} />
        <div>
          <h3>Verificar cita</h3>
          <p>
            Busca una frase literal de 3 a 24 palabras. Conserva las tildes y
            los signos de puntuación.
          </p>
        </div>
      </div>
      <div className="guide-item">
        <Icon name="shield" size={20} />
        <div>
          <h3>Contrastar afirmación</h3>
          <p>
            Un modelo experimental analiza en tu dispositivo si cada fragmento
            respalda o contradice lo escrito, o si falta evidencia. La primera
            descarga ocupa unos 142 MB.
          </p>
        </div>
      </div>
      <p className="guide-note">
        Si una búsqueda no arroja resultados, la propuesta podría aparecer en
        otras páginas del plan. Puedes revisar el PDF completo en «Planes de
        trabajo».
      </p>
      <a
        href="/avisos.txt"
        className="external"
        target="_blank"
        rel="noreferrer"
      >
        Modelo y licencias <Icon name="outward" size={14} />
      </a>
    </Modal>
  );
}
