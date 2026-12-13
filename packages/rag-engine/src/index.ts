import type { ConsultationResult, EvidencePassage } from "@verifica-ec/shared";

export async function consultElectoralPlans(
  retrieve: () => Promise<EvidencePassage[]>,
  verify?: (passage: EvidencePassage) => EvidencePassage | null,
): Promise<ConsultationResult> {
  const passages = await retrieve();
  return {
    passages: verify
      ? passages.map(verify).filter((passage) => passage !== null)
      : passages,
  };
}
