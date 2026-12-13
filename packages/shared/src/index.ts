export interface HealthResponse {
  status: "ok";
}

export interface ElectoralCandidate {
  id: string;
  name: string;
  office: string;
  jurisdiction: string;
  documentCount: number;
  plans: { sourceUrl: string; pages: number[] }[];
}

export interface EvidencePassage {
  documentId: string;
  title: string;
  candidate: string;
  office: string;
  jurisdiction: string;
  sourceUrl: string;
  page: number;
  excerpt: string;
  theme?: string;
}

export interface ConsultationResult {
  passages: EvidencePassage[];
}

export type ConsultationMode = "search" | "quote";

/** Solo pistas para repetir la búsqueda. El servidor obtiene las citas de nuevo. */
export interface ChatContext {
  topic: string;
  ids: string[];
  area?: string;
  order: string[];
}

export interface ChatReply extends ConsultationResult {
  lead?: string;
  context?: ChatContext;
  message: string;
  mode: "guide" | "ai" | "extract" | "unknown";
  points: { source: number; text: string; quote: string }[];
  suggestions: string[];
}
