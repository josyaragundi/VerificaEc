import { normalize } from "./conversation.ts";

export const planThemes = [
  {
    label: "Seguridad y convivencia",
    followup: "seguridad ciudadana",
    query: "delincuencia delitos violencia",
    matches:
      /\b(delincu\w*|delito\w*|violencia|inseguridad|seguridad ciudadana|videovigilancia)\b/,
  },
  {
    label: "Movilidad y transporte",
    followup: "transporte público",
    query: "movilidad transporte masivo buses",
    matches:
      /\b(movilidad|transporte (masivo|publico|urbano)|metrovia|rutas de buses|ciclovia\w*|seguridad vial)\b/,
  },
  {
    label: "Agua y saneamiento",
    followup: "agua y saneamiento",
    query: "agua alcantarillado saneamiento",
    matches:
      /\b(agua potable|aguas residuales|alcantarillado|saneamiento|plantas? de tratamiento)\b/,
  },
  {
    label: "Empleo y economía",
    followup: "empleo y capacitación",
    query: "empleo emprendimiento capacitacion oficios",
    matches:
      /\b(empleo|emprend\w*|oficios|economia local|desarrollo productivo|ferias productivas)\b/,
  },
  {
    label: "Ambiente y gestión de riesgos",
    followup: "conservación y gestión de riesgos",
    query: "conservacion recursos naturales mitigacion",
    matches:
      /\b(cambio climatico|riesgos? de desastres|inundacion\w*|recursos naturales|desazolve|drenaje|reforest\w*)\b/,
  },
  {
    label: "Residuos y reciclaje",
    followup: "residuos y reciclaje",
    query: "residuos solidos recoleccion reciclaje",
    matches:
      /\b(residuos solidos|recicl\w*|desechos|recoleccion de basura|aseo urbano)\b/,
  },
  {
    label: "Servicios sociales y salud",
    followup: "salud y atención social",
    query: "salud educacion discapacidad atencion social",
    matches:
      /\b(salud|educacion|discapacidad|adultos mayores|atencion social|centros? de atencion)\b/,
  },
  {
    label: "Cultura, deporte y comunidad",
    followup: "cultura y deporte",
    query: "deporte cultura espacios comunitarios",
    matches:
      /\b(deport\w*|centros? culturales|patrimonio cultural|cultura de paz|bibliotecas?|espacios comunitarios|escuela civica)\b/,
  },
] as const;

export function matchesTheme(label: string, text: string) {
  return (
    planThemes
      .find((theme) => theme.label === label)
      ?.matches.test(normalize(text)) ?? false
  );
}

export function nearDuplicate(first: string, second: string) {
  const terms = (text: string) =>
    new Set(
      normalize(text)
        .split(" ")
        .filter((word) => word.length >= 5)
        .map((word) => word.slice(0, 6)),
    );
  const a = terms(first),
    b = terms(second);
  if (normalize(first) === normalize(second)) return true;
  const common = [...a].filter((word) => b.has(word)).length;
  return common >= 3 && common / Math.max(a.size, b.size) >= 0.65;
}
