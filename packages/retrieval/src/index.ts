import type { ElectoralCandidate, EvidencePassage } from "@verifica-ec/shared";

type CatalogRow = Omit<ElectoralCandidate, "documentCount"> & {
  document_count: number;
};
type PassageRow = Omit<EvidencePassage, "documentId" | "sourceUrl"> & {
  document_id: string;
  source_url: string;
};

function passageFromRow({
  document_id,
  source_url,
  ...row
}: PassageRow): EvidencePassage {
  return { ...row, documentId: document_id, sourceUrl: source_url };
}

export function createRetrieval(
  projectUrl: string,
  publicKey: string,
  deadline?: AbortSignal,
) {
  async function rpc<Row>(name: string, args: object): Promise<Row[]> {
    const timeout = AbortSignal.timeout(7000);
    const response = await fetch(new URL(`/rest/v1/rpc/${name}`, projectUrl), {
      method: "POST",
      headers: { apikey: publicKey, "content-type": "application/json" },
      body: JSON.stringify(args),
      signal: deadline ? AbortSignal.any([deadline, timeout]) : timeout,
    });
    if (!response.ok)
      throw new Error(`Supabase RPC ${name}: ${response.status}`);
    return response.json<Row[]>();
  }

  return {
    async catalog(): Promise<ElectoralCandidate[]> {
      const rows = await rpc<CatalogRow>("electoral_catalog_with_coverage", {});
      return rows.map(({ document_count, ...row }) => ({
        ...row,
        documentCount: document_count,
      }));
    },
    async search(
      question: string,
      candidateId?: string,
    ): Promise<EvidencePassage[]> {
      const rows = await rpc<PassageRow>("search_electoral_evidence", {
        p_question: question,
        p_candidate: candidateId ?? null,
      });
      return rows.map(passageFromRow);
    },
    async findQuote(
      quote: string,
      candidateId?: string,
    ): Promise<EvidencePassage[]> {
      const rows = await rpc<PassageRow>("verify_electoral_quote", {
        p_quote: quote,
        p_candidate: candidateId ?? null,
      });
      return rows.map(passageFromRow);
    },
  };
}
