import { useEffect, useState } from "react";
import type { ElectoralCandidate } from "@verifica-ec/shared";
import { coverage, filterPlans, loadCatalog } from "@/lib/catalog";
import { pageRanges } from "@/lib/response";
import type { Account } from "@/lib/history";
import { Icon } from "./Icons";

type CatalogState =
  | { status: "loading" | "error" }
  | { status: "ready"; candidates: ElectoralCandidate[] };

export function AdminCatalog({ account }: { account: Account }) {
  const [catalog, setCatalog] = useState<CatalogState>({ status: "loading" });
  const [query, setQuery] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [removing, setRemoving] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    loadCatalog(controller.signal)
      .then((candidates) => {
        if (!controller.signal.aborted)
          setCatalog({ status: "ready", candidates });
      })
      .catch(() => {
        if (!controller.signal.aborted) setCatalog({ status: "error" });
      });
    return () => controller.abort();
  }, [refresh]);

  const candidates = catalog.status === "ready" ? catalog.candidates : [];
  const total = coverage(candidates).plans;
  const matches = filterPlans(candidates, query, "");
  const shown = coverage(matches).plans;

  async function removePlan(name: string, sourceUrl: string) {
    const confirmed = window.confirm(
      `¿Retirar el plan de ${name} del catálogo? Se ocultará del chat y se conservará el registro para auditoría.`,
    );
    if (!confirmed || removing) return;
    setRemoving(sourceUrl);
    setError("");
    const { error: updateError } = await account.client
      .from("documents")
      .update({ consultation_enabled: false })
      .eq("cne_source_url", sourceUrl)
      .eq("consultation_enabled", true);
    if (updateError) {
      setError("No pudimos retirar este plan. Vuelve a intentarlo.");
    } else {
      setRefresh((value) => value + 1);
    }
    setRemoving("");
  }

  return (
    <section className="admin-card" aria-labelledby="admin-catalog-title">
      <div className="admin-section-head">
        <h2 id="admin-catalog-title">Planes consultables</h2>
        {catalog.status === "ready" && (
          <span className="admin-count">{total} PDF</span>
        )}
      </div>
      <p>Planes indexados para el chat, con enlace al PDF oficial del CNE.</p>
      {error && (
        <p className="admin-error" role="alert">
          {error}
        </p>
      )}
      {catalog.status === "loading" && (
        <p role="status">Cargando el catálogo…</p>
      )}
      {catalog.status === "error" && (
        <>
          <p role="alert">No pudimos cargar el catálogo de planes.</p>
          <button
            type="button"
            className="secondary admin-catalog-retry"
            onClick={() => {
              setCatalog({ status: "loading" });
              setRefresh((value) => value + 1);
            }}
          >
            Reintentar
          </button>
        </>
      )}
      {catalog.status === "ready" &&
        (total ? (
          <>
            <label className="finder admin-catalog-search">
              <Icon name="search" />
              <input
                type="search"
                aria-label="Buscar PDF del catálogo"
                placeholder="Nombre, cargo o lugar"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
            </label>
            {query.trim() && (
              <p className="admin-catalog-results" role="status">
                {shown} de {total} PDF
              </p>
            )}
            {shown ? (
              <ul className="admin-files admin-catalog-files">
                {matches.flatMap((candidate) =>
                  candidate.plans.map((plan, index) => (
                    <li key={candidate.id + ":" + plan.sourceUrl}>
                      <div className="admin-plan-info">
                        <strong>{candidate.name}</strong>
                        <small>
                          {candidate.office} · {candidate.jurisdiction}
                        </small>
                        <small>
                          {plan.pages.length === 1
                            ? "Página indexada "
                            : "Páginas indexadas "}
                          {pageRanges(plan.pages)}
                        </small>
                      </div>
                      <a
                        className="external"
                        href={plan.sourceUrl}
                        target="_blank"
                        rel="noreferrer"
                        aria-label={`Abrir PDF del CNE de ${candidate.name}${candidate.plans.length > 1 ? `, documento ${index + 1}` : ""}`}
                      >
                        PDF <Icon name="outward" size={14} />
                      </a>
                      <button
                        type="button"
                        className="secondary admin-remove-plan"
                        disabled={removing === plan.sourceUrl}
                        onClick={() =>
                          void removePlan(candidate.name, plan.sourceUrl)
                        }
                      >
                        <Icon name="trash" size={15} />
                        {removing === plan.sourceUrl
                          ? "Retirando…"
                          : "Retirar"}
                      </button>
                    </li>
                  )),
                )}
              </ul>
            ) : (
              <p>Sin coincidencias. Prueba con otro nombre o lugar.</p>
            )}
          </>
        ) : (
          <p>El catálogo aún no tiene planes publicados.</p>
        ))}
    </section>
  );
}
