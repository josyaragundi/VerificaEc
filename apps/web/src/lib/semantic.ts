export type Verdict = "supported" | "contradicted" | "insufficient_evidence";

export const verdictText: Record<Verdict, string> = {
  supported: "El fragmento respalda la afirmación",
  contradicted: "El fragmento contradice la afirmación",
  insufficient_evidence: "Evidencia insuficiente en este fragmento",
};

const negation =
  /(?<!\p{L})(no|nunca|jamás|sin|excluye|descarta|rechaza|prohíbe|niega|elimina|únicamente|exclusivamente|solo)(?!\p{L})/iu;

export function decideRelation(
  excerpt: string,
  claim: string,
  logits: ArrayLike<number>,
): Verdict {
  const scores = Array.from(logits);
  if (scores.length !== 3 || !scores.every(Number.isFinite))
    return "insufficient_evidence";
  const max = Math.max(...scores);
  const probability =
    1 / scores.reduce((total, value) => total + Math.exp(value - max), 0);
  if (probability < 0.8) return "insufficient_evidence";
  // El modelo puede confundir la coincidencia de vocabulario con el respaldo.
  if (scores[0] === max) {
    const amounts = (text: string) =>
      text.match(/\d+(?:[.,]\d+)*(?:\s*%)?/g) ?? [];
    const evidence = new Set(amounts(excerpt));
    if (
      negation.test(claim) !== negation.test(excerpt) ||
      amounts(claim).some((value) => !evidence.has(value))
    )
      return "insufficient_evidence";
    return "supported";
  }
  return scores[2] === max ? "contradicted" : "insufficient_evidence";
}
