import type {
  ChatContext,
  ChatReply,
  ElectoralCandidate,
} from "@verifica-ec/shared";

export const normalize = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
export function isCitizenSecurity(topic: string) {
  return (
    /\b(seguridad (ciudadana|publica|comunitaria|municipal)|delincu\w*|inseguridad)\b/.test(
      topic,
    ) || topic === "seguridad"
  );
}
const words = (s: string) => normalize(s).split(" ").filter(Boolean);
const ignore = new Set(
  words(
    "a acerca aca ahora algun alguna algunos algunas algo ambos ambas ante aqui asi ayudar ayudame cada candidatos candidato candidata candidatas candidatura candidaturas como con contra cual cuales cuando cuanto cuanta cuantos cuantas dame de del desde dice dicen dime donde el ella ellas ellos en entonces entre es esa ese eso estas este esta estos esto estos explica explicame favor fue guayas ha hacen hacer haran hay habla hablan hasta hola la las le les lo los mas me menciona mencionan mi mismo misma mismas mismos muestra muestrame nos o ofrece ofrecen otra otras otro otros para pero plan planes plantea plantean por propone proponen propuesta propuestas puede puedes pueden que quien quienes quiero quisiera respecto saber se segun si sobre son su sus te tiene tienen toda todas todo todos tu un una unos unas ver y yo comparar compara comparame comparacion vs versus diferencia diferencias hay tambien al tema medidas acciones concretas concreto electoral electorales informacion detalle detalles amplia ampliar resume resumelo resumen forma sencilla palabras simples sencillo brevemente breve solo mejor principales principal puntos ellos ellos aqui indícame cuentame cuentame hacer haria harian piensan piensa cuales seriam seria podrias contempla contemplan presentar presenta presentan alcaldia alcalde alcaldesa canton provincia prefecta prefecto",
  ),
);
const details =
  /\b(cuanto|cuantos|cuanta|cuantas|cuando|presupuesto|costo|costaria|costos|plazos?|metas?|fechas?|financiamiento|financia|cifras?|pagina|paginas|fuentes?|enlace|dinero|tiempo|ejecutaria|implementaria|beneficiarios|beneficia|diferencias?|parecen|comparalos|comparalas|resumelo|resumir|resume|explica|explicame|detalles|anterior|eso|esto|esas|ellos|ellas|ambos|ambas)\b/;
const areas = ["Durán", "Guayaquil", "Prefectura"];
const subjectTerms = words(
  "alcantarillado ambiente capacitacion cultura delincuencia deporte drenaje educacion empleo guayaquil inundacion inundaciones movilidad prefectura presupuesto reciclaje residuos saneamiento seguridad transporte",
);

function closeToken(a: string, b: string) {
  if (a === b) return true;
  if (a.length < 5 || b.length < 5 || Math.abs(a.length - b.length) > 1)
    return false;
  if (a.length === b.length) {
    const first = [...a].findIndex((letter, index) => letter !== b[index]);
    if (
      a[first] === b[first + 1] &&
      a[first + 1] === b[first] &&
      a.slice(first + 2) === b.slice(first + 2)
    )
      return true;
  }
  let i = 0;
  let j = 0;
  let edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      i++;
      j++;
      continue;
    }
    if (++edits > 1) return false;
    if (a.length > b.length) i++;
    else if (b.length > a.length) j++;
    else {
      i++;
      j++;
    }
  }
  return edits + (a.length - i) + (b.length - j) <= 1;
}
export function inArea(c: ElectoralCandidate, area?: string) {
  return !area || c.jurisdiction === area || c.office === area;
}
export function guide(message: string, suggestions: string[] = []): ChatReply {
  return { mode: "guide", message, suggestions, points: [], passages: [] };
}
export const starters = [
  "¿Qué proponen para prevenir inundaciones?",
  "¿Qué planes impulsan el empleo juvenil?",
  "¿Cómo mejorarían el transporte público?",
];
export function readContext(raw: unknown): ChatContext | undefined {
  if (!raw || typeof raw !== "object") return;
  const { topic, ids, area, order } = raw as ChatContext;
  if (
    typeof topic !== "string" ||
    topic.length > 220 ||
    (area !== undefined && !areas.includes(area))
  )
    return;
  if (
    ![ids, order].every(
      (arr) =>
        Array.isArray(arr) &&
        arr.length <= 6 &&
        arr.every((v) => typeof v === "string" && v.length <= 40),
    )
  )
    return;
  return { topic, ids, area, order };
}

type Search = { scope: ChatContext; extra: string };
export function planQuestion(
  question: string,
  catalog: ElectoralCandidate[],
  pin?: string,
  previous?: ChatContext,
): Search | ChatReply {
  const names = new Set(catalog.flatMap(({ name }) => words(name)));
  const clean = words(question)
    .map((word) => {
      if (names.has(word) || ignore.has(word) || subjectTerms.includes(word))
        return word;
      const matches = subjectTerms.filter((term) => closeToken(word, term));
      return matches.length === 1 ? matches[0] : word;
    })
    .join(" ");
  if (
    /^(hola( que tal)?|buenas( tardes| noches)?|buenos dias|ayuda|que (puedes hacer|haces|puedo preguntar)|como (funcionas|te uso|pregunto)|quien eres|hola como estas|como estas)$/.test(
      clean,
    )
  )
    return guide(
      "¡Hola! Puedo explicarte una propuesta, comparar planes o localizar una cita del CNE. Prueba con un tema como el transporte y luego pregúntame «¿Y en Durán?».",
      starters,
    );
  if (/^(muchas )?gracias( por (la )?ayuda)?$|^ok( gracias)?$/.test(clean))
    return guide(
      "¡Con gusto! Si quieres, podemos revisar otra propuesta o volver a las fuentes.",
      starters,
    );
  if (
    /\b(por quien (debo )?vot|a quien (debo )?(elegir|vot)|recomiendame (un )?candidat|mejor candidat|quien es (el |la )?mejor|quien (ganara|va a ganar))/.test(
      clean,
    )
  )
    return guide(
      "Puedo ayudarte a comparar lo que plantean las candidaturas sobre un mismo tema. ¿Qué te interesa revisar?",
      starters,
    );
  const selected = catalog.find((c) => c.id === pin);
  if (pin && !selected)
    return guide(
      "Esa candidatura ya no está disponible. Elige otra del catálogo.",
    );
  const spoken = words(clean);
  const reset =
    /\b(todas|todos|en general|sin filtro|otras candidaturas|otra candidatura)\b/.test(
      clean,
    );
  const area =
    areas.find((a) => spoken.includes(normalize(a))) ??
    (spoken.includes("prefecto") || spoken.includes("prefecta")
      ? "Prefectura"
      : undefined);
  const nameTokens = catalog.map((c) => ({ c, tokens: words(c.name) }));
  const matches = nameTokens
    .filter(({ tokens }) => {
      const shared = tokens.filter(
        (t) => t.length > 2 && spoken.some((word) => closeToken(t, word)),
      );
      return (
        shared.length >= 2 ||
        shared.some(
          (t) =>
            nameTokens.filter((entry) =>
              entry.tokens.some((word) => closeToken(word, t)),
            ).length === 1,
        )
      );
    })
    .sort(
      (a, b) =>
        Math.min(
          ...a.tokens
            .filter((t) => spoken.some((word) => closeToken(t, word)))
            .map((t) =>
              Math.min(
                ...spoken
                  .map((word, index) =>
                    closeToken(t, word) ? index : Infinity,
                  )
                  .filter(Number.isFinite),
              ),
            ),
        ) -
        Math.min(
          ...b.tokens
            .filter((t) => spoken.some((word) => closeToken(t, word)))
            .map((t) =>
              Math.min(
                ...spoken
                  .map((word, index) =>
                    closeToken(t, word) ? index : Infinity,
                  )
                  .filter(Number.isFinite),
              ),
            ),
        ),
    );
  if (!matches.length && !selected) {
    const ambiguous = nameTokens.filter(({ tokens }) =>
      tokens.some((t) => t.length > 2 && spoken.includes(t)),
    );
    if (ambiguous.length > 1)
      return guide(
        "Hay varias candidaturas con ese nombre. ¿A cuál te refieres?",
        ambiguous
          .map(({ c, tokens }) =>
            question.replace(/\p{L}+/gu, (word) =>
              tokens.includes(normalize(word)) ? c.name : word,
            ),
          )
          .slice(0, 4),
      );
  }
  const known = (id: string) => catalog.some((c) => c.id === id);
  let ids = matches.map((m) => m.c.id);
  if (ids.length > 4)
    return guide(
      "Puedo comparar hasta cuatro candidaturas por pregunta. Indica sus nombres y el tema que quieres comparar.",
    );
  const ordinal = spoken.find((w) =>
    /^(primer[oa]?|segund[oa]|tercer[oa]?|cuart[oa]|quint[oa])$/.test(w),
  );
  if (!ids.length && previous && ordinal && spoken.length < 9) {
    const i = ["primer", "segund", "tercer", "cuart", "quint"].findIndex((t) =>
      ordinal.startsWith(t),
    );
    const id = previous.order[i];
    if (id && known(id)) ids = [id];
  }
  if (
    selected &&
    (ids.some((id) => id !== pin) || (area && !inArea(selected, area)) || reset)
  )
    return guide(
      "El filtro está en " +
        selected.name +
        ". Selecciona «Todas las candidaturas» para consultar otros planes o hacer una comparación.",
    );
  if (selected) ids = [selected.id];
  const scopeArea =
    area ?? (!ids.length && !reset ? previous?.area : undefined);
  if (!ids.length && !reset && !area && previous)
    ids = previous.ids.filter(known);
  if (
    ids.some(
      (id) =>
        !inArea(
          catalog.find((c) => c.id === id)!,
          scopeArea,
        ),
    )
  )
    return guide(
      "La candidatura que mencionas no pertenece a esa jurisdicción. ¿Quieres consultar su plan o buscar por territorio?",
    );
  const dropped = new Set([
    ...matches.flatMap((m) => m.tokens),
    ...spoken.filter((word) =>
      matches.some(({ tokens }) =>
        tokens.some((token) => closeToken(token, word)),
      ),
    ),
  ]);
  const terms = spoken.filter(
    (t) =>
      !ignore.has(t) &&
      !dropped.has(t) &&
      t !== ordinal &&
      !areas.some((a) => normalize(a) === t) &&
      (t.length > 2 || /^\d+$/.test(t)),
  );
  if (
    !terms.length &&
    /\b(quienes|cuantos|lista|cuales|nombres|catalogo)\b/.test(clean) &&
    /\b(candidat\w*|planes|alcald\w*|prefect\w*)\b/.test(clean) &&
    !/\b(propon\w*|propuestas)\b/.test(clean)
  ) {
    const list = catalog.filter(
      (c) => inArea(c, scopeArea) && (!ids.length || ids.includes(c.id)),
    );
    return guide(
      "En el catálogo hay " +
        list.length +
        (list.length === 1 ? " candidatura" : " candidaturas") +
        (scopeArea ? " para " + scopeArea : "") +
        ".\n\n" +
        [...new Set(list.map((c) => c.jurisdiction))]
          .map(
            (place) =>
              place +
              " · " +
              list
                .filter((c) => c.jurisdiction === place)
                .map((c) => c.name)
                .join(", "),
          )
          .join("\n\n") +
        "\n\nPuedes preguntar por cualquiera de estos planes.",
      starters,
    );
  }
  const asksOverview =
    matches.length === 1 &&
    !terms.length &&
    /\b(propon\w*|plantea|planes?|propuestas?)\b/.test(clean);
  const follow =
    previous &&
    !asksOverview &&
    (!terms.length ||
      /\b(diferencian|distinguen|coinciden|tienen en comun|puedes resumir|en pocas palabras|mas detalles|otras medidas|que mas)\b/.test(
        clean,
      ) ||
      (details.test(clean) &&
        !/\b(sobre|respecto a|en materia de)\b/.test(clean) &&
        terms.length < 5));
  if (
    follow &&
    !ids.length &&
    !area &&
    !reset &&
    /\b(ellos|ellas|esos|ambas|ambos|compara\w*|diferenc\w*|primeros|estas propuestas|resum\w*)\b/.test(
      clean,
    )
  )
    ids = previous.order.filter(known).slice(0, 4);
  const topic = follow
    ? previous.topic
    : terms.length
      ? terms.join(" ").slice(0, 220)
      : ids.length === 1
        ? "principales propuestas"
        : "";
  const sameSources =
    /diferencian|diferencias|comparalos|comparalas|en comun|resumelo/.test(
      clean,
    );
  if (!topic && !ids.length && !scopeArea)
    return guide(
      "¿Sobre qué tema quieres que busque en los planes de Guayas? También puedes escribir el nombre de una candidatura.",
      starters,
    );
  return {
    scope: { topic, ids, area: scopeArea, order: [] },
    extra:
      follow && terms.length && !sameSources
        ? terms.join(" ").slice(0, 100)
        : "",
  };
}

export function searchPhrases(plan: Search): string[] {
  const { topic, ids } = plan.scope;
  if (!topic || topic === "principales propuestas")
    return [
      "objetivos programas proyectos",
      "mejorar movilidad transporte público",
      "fortalecer implementar acciones conservación",
    ];
  if (isCitizenSecurity(topic)) {
    const searches = [
      "delincuencia delitos violencia",
      "policía videovigilancia patrullaje prevención",
      "seguridad ciudadana comunitaria",
    ];
    if (plan.extra) searches.unshift(topic + " " + plan.extra);
    if (!["seguridad", "seguridad ciudadana"].includes(topic))
      searches.unshift(topic);
    return [...new Set(searches)].slice(
      0,
      plan.scope.area && !ids.length ? 1 : 3,
    );
  }
  const phrases = [topic];
  if (plan.extra) phrases.push((topic + " " + plan.extra).trim());
  if (ids.length === 1 || !plan.scope.area) {
    const related = [
      [/inund|drenaj|lluvia/, "drenaje inundaciones"],
      [/empleo|laboral|trabajo|desemple/, "empleo capacitación jóvenes"],
      [/transporte|movilidad|buses|metrovia/, "transporte público movilidad"],
      [/residuo|basura|desecho/, "recolección residuos sólidos"],
      [/agua potable|tanquero/, "abastecimiento agua potable"],
    ] as const;
    const expansion = related.find(([pattern]) => pattern.test(topic))?.[1];
    if (expansion) phrases.push(expansion);
  }
  return [...new Set(phrases)].slice(0, plan.scope.area && !ids.length ? 1 : 3);
}
