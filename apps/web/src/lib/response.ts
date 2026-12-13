import type {
  ChatReply,
  ConsultationResult,
  EvidencePassage,
} from "@verifica-ec/shared";
import type { Verdict } from "./semantic";

export type Mode = "chat" | "quote" | "claim";
export type Reply = ChatReply & { verdicts?: Verdict[] };
export type Turn = {
  id: string;
  question: string;
  mode: Mode;
  candidate?: string;
  candidateId?: string;
  context?: ChatReply["context"];
  reply?: Reply;
  error?: string;
};

export function checkReply(
  mode: "quote" | "claim",
  result: ConsultationResult,
  verdicts?: Verdict[],
): Reply {
  const { passages } = result;
  let message: string;
  if (mode === "quote") {
    if (!passages.length)
      message =
        "No encontré esa frase literal en las páginas seleccionadas. Prueba con una parte más corta y conserva las tildes y la puntuación del PDF.";
    else if (passages.length === 1)
      message =
        "Sí, encontré la cita en la página " +
        passages[0].page +
        " del plan de " +
        passages[0].candidate +
        ".";
    else
      message =
        "La frase aparece en " +
        passages.length +
        " fragmentos. Puedes leerla en su contexto abriendo cada página.";
  } else if (!passages.length)
    message =
      "No encontré evidencia suficiente para contrastar esa afirmación en las páginas seleccionadas. ¿Puedes precisar la medida o elegir una candidatura?";
  else if (!verdicts)
    message =
      "El análisis se interrumpió. Conservé los fragmentos para que puedas revisarlos.";
  else {
    const support = verdicts.filter((v) => v === "supported").length;
    const against = verdicts.filter((v) => v === "contradicted").length;
    if (support && against)
      message =
        "Hay pasajes que respaldan la afirmación y otros que la contradicen. Revisa a qué plan se refiere cada uno.";
    else if (support)
      message =
        support === 1
          ? "Un fragmento respalda la afirmación."
          : support + " fragmentos respaldan la afirmación.";
    else if (against)
      message =
        against === 1
          ? "Un fragmento contradice la afirmación."
          : against + " fragmentos contradicen la afirmación.";
    else
      message =
        "La evidencia disponible no basta para confirmar ni descartar la afirmación.";
    const uncertain = verdicts.length - support - against;
    if (uncertain && (support || against))
      message +=
        uncertain === 1
          ? " Otro fragmento no permite concluir."
          : " Otros " + uncertain + " fragmentos no permiten concluir.";
  }
  return {
    mode: "extract",
    passages,
    message,
    verdicts,
    points: [],
    suggestions: [],
  };
}

export function pageRanges(pages: number[]) {
  const ranges: string[] = [];
  let start = pages[0];
  for (const [i, page] of pages.entries())
    if (pages[i + 1] !== page + 1) {
      ranges.push(start === page ? String(page) : start + "–" + page);
      start = pages[i + 1];
    }
  return ranges.join(", ");
}

export function citations(reply: Reply) {
  return reply.points.length
    ? reply.points.map((p) => p.source)
    : reply.passages.map((_, i) => i);
}

export function answerGroups(reply: Reply) {
  const groups = new Map<
    string,
    {
      candidate: string;
      points: { source: EvidencePassage; text: string }[];
    }
  >();
  for (const point of reply.points) {
    const source = reply.passages[point.source];
    if (!source) continue;
    const group = groups.get(source.candidate) ?? {
      candidate: source.candidate,
      points: [],
    };
    const sentence = point.text.charAt(0).toUpperCase() + point.text.slice(1);
    group.points.push({
      source,
      text: /[.!?]$/.test(sentence) ? sentence : sentence + ".",
    });
    groups.set(source.candidate, group);
  }
  return [...groups.values()];
}

export function copyText(reply: Reply) {
  const cite = (p: EvidencePassage) =>
    p.candidate +
    " · " +
    p.office +
    ", " +
    p.jurisdiction +
    " · pág. " +
    p.page +
    "\n" +
    p.sourceUrl;
  return [
    reply.lead,
    ...(reply.points.length
      ? answerGroups(reply).map(({ candidate, points }) =>
          [
            candidate,
            ...points.map(
              ({ source, text }) =>
                `• ${source.theme ? source.theme + " — " : ""}${text} (p. ${source.page})\n${source.sourceUrl}`,
            ),
          ].join("\n"),
        )
      : reply.passages.map((p) => "«" + p.excerpt + "»\n" + cite(p))),
    reply.message,
  ]
    .filter(Boolean)
    .join("\n\n");
}
