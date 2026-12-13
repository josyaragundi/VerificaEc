import { useEffect, useState } from "react";
import type { Account } from "@/lib/history";

type Result = {
  mode: "rag" | "rag_with_verification";
  metric: string;
  value: number;
};
type Experiment = {
  id: string;
  name: string;
  dataset_version: string;
  experiment_results: Result[];
};

const metricLabels = {
  accuracy: "Exactitud",
  macro_f1: "F1 macro",
  support_precision: "Precisión de los respaldos",
  accepted_claims: "Afirmaciones respaldadas",
  false_accepted_claims: "Respaldos erróneos",
  abstentions: "Abstenciones",
  citation_coverage: "Cobertura de citas",
  latency_ms: "Latencia en milisegundos",
} as const;

const percent = new Intl.NumberFormat("es-EC", {
  style: "percent",
  maximumFractionDigits: 1,
});
const decimal = new Intl.NumberFormat("es-EC", { maximumFractionDigits: 1 });

function display(result: Result | undefined) {
  if (!result || !Number.isFinite(result.value)) return "Sin datos";
  const asPercent = ["accuracy", "support_precision", "citation_coverage"];
  const metric = result.metric.split("/").at(-1) ?? "";
  if (asPercent.includes(metric)) return percent.format(result.value);
  if (metric === "macro_f1") return result.value.toFixed(3);
  return decimal.format(result.value);
}

export function AdminEvaluation({ account }: { account: Account }) {
  const [experiments, setExperiments] = useState<Experiment[]>();
  const [failed, setFailed] = useState(false);
  const client = account.client;
  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      const { data, error } = await client
        .from("experiments")
        .select("id,name,dataset_version,experiment_results(mode,metric,value)")
        .order("created_at", { ascending: false })
        .limit(12)
        .abortSignal(controller.signal);
      if (controller.signal.aborted) return;
      if (error) setFailed(true);
      else setExperiments(data as Experiment[]);
    })();
    return () => controller.abort();
  }, [client]);

  return (
    <section className="admin-card" aria-labelledby="evaluation-title">
      <h2 id="evaluation-title">Evaluación del verificador</h2>
      <p>
        El piloto compara etiquetas de respaldo en pares de afirmación y
        evidencia reservados para la prueba.
      </p>
      {failed && <p role="alert">No se pudieron consultar los experimentos.</p>}
      {!failed && !experiments && <p role="status">Cargando resultados…</p>}
      {experiments?.length === 0 && <p>Aún no hay experimentos registrados.</p>}
      {experiments?.map((experiment) => (
        <details key={experiment.id} className="admin-experiment">
          <summary>{experiment.name}</summary>
          <div className="admin-metrics">
            <table>
              <thead>
                <tr>
                  <th scope="col">Métrica</th>
                  <th scope="col">Sin verificación</th>
                  <th scope="col">Con verificación</th>
                </tr>
              </thead>
              <tbody>
                {Object.entries(metricLabels).flatMap(([metric, label]) => {
                  const rows = experiment.experiment_results.filter(
                    (result) =>
                      result.metric === "test/" + metric ||
                      result.metric === metric,
                  );
                  if (!rows.length) return [];
                  return (
                    <tr key={metric}>
                      <th scope="row">{label}</th>
                      <td>
                        {display(rows.find(({ mode }) => mode === "rag"))}
                      </td>
                      <td>
                        {display(
                          rows.find(
                            ({ mode }) => mode === "rag_with_verification",
                          ),
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </details>
      ))}
    </section>
  );
}
