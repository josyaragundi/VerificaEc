import { isOfficialPlan, officialPageUrl } from "@verifica-ec/citations";
import type { ElectoralCandidate, EvidencePassage } from "@verifica-ec/shared";

export function verifyCatalogEntry(
  candidate: ElectoralCandidate,
): ElectoralCandidate {
  const plans = candidate.plans.filter(
    (plan) =>
      isOfficialPlan(plan.sourceUrl) &&
      plan.pages.length > 0 &&
      plan.pages.every((page) => Number.isSafeInteger(page) && page > 0),
  );
  return { ...candidate, plans, documentCount: plans.length };
}

export function unwrapQuote(input: string): string {
  const text = input.trim().normalize("NFC");
  const wrappers = ["«»", "“”", '""', "‘’", "''"];
  return text.length >= 2 && wrappers.includes(text[0] + text[text.length - 1])
    ? text.slice(1, -1).trim()
    : text;
}

/** Comprueba la procedencia de un fragmento. La evidencia no califica su veracidad semántica. */
export function verifyProvenance(
  passage: EvidencePassage,
): EvidencePassage | null {
  const sourceUrl = officialPageUrl(passage.sourceUrl, passage.page);
  const excerpt = passage.excerpt.replace(/[⟦⟧]/g, "").trim();
  if (!sourceUrl || !excerpt || !passage.documentId || !passage.candidate)
    return null;
  return { ...passage, excerpt, sourceUrl };
}

export function verifyLiteralQuote(
  quote: string,
  passage: EvidencePassage,
): EvidencePassage | null {
  const source = verifyProvenance(passage);
  const normalize = (text: string) =>
    text.trim().replace(/\s+/g, " ").toLocaleLowerCase("es-EC");
  return source && normalize(quote) === normalize(source.excerpt)
    ? source
    : null;
}
