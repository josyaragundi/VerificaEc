import type { ElectoralCandidate } from "@verifica-ec/shared";

export async function loadCatalog(
  signal: AbortSignal,
): Promise<ElectoralCandidate[]> {
  const response = await fetch("/api/catalog", { signal });
  if (!response.ok) throw new Error("Catálogo no disponible");
  return response.json();
}

export function normalizeText(value: string) {
  return value
    .toLocaleLowerCase("es-EC")
    .normalize("NFD")
    .replace(/\p{M}/gu, "");
}

export function territory(c: ElectoralCandidate) {
  return c.office === "Prefectura" ? c.office : c.jurisdiction;
}
export function filterPlans(
  candidates: ElectoralCandidate[],
  query: string,
  area: string,
) {
  const terms = normalizeText(query)
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
  return candidates.filter((c) => {
    if (area && territory(c) !== area) return false;
    const text = normalizeText([c.name, c.office, c.jurisdiction].join(" "));
    return terms.every((term) => text.includes(term));
  });
}
export function coverage(candidates: ElectoralCandidate[]) {
  const documents = candidates.flatMap((c) => c.plans);
  return {
    plans: documents.length,
    pages: documents.reduce((sum, plan) => sum + plan.pages.length, 0),
  };
}
