export const sourceBucket = "source-documents";
const maxBytes = 50_000_000;
const sourceTypes: Readonly<Record<string, string>> = {
  pdf: "application/pdf",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  txt: "text/plain",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
};
export const sourceFileAccept = Object.keys(sourceTypes)
  .map((type) => "." + type)
  .join(",");

export function validateSourceFile(file: Pick<File, "name" | "size">) {
  const extension = /\.([a-z]+)$/i.exec(file.name)?.[1].toLowerCase();
  const contentType =
    extension && Object.hasOwn(sourceTypes, extension)
      ? sourceTypes[extension]
      : undefined;
  if (!contentType)
    return { error: "Selecciona un PDF, DOC, DOCX, TXT, JPG, PNG o WebP." };
  if (!file.size) return { error: "El archivo está vacío." };
  if (file.size > maxBytes)
    return { error: "El archivo supera el límite de 50 MB." };
  return { contentType };
}

export function sourceObjectName(name: string) {
  const dot = name.lastIndexOf(".");
  const stem = name
    .slice(0, dot)
    .normalize("NFKD")
    .replace(/[^\w.() -]/g, "")
    .trim()
    .slice(0, 120);
  return (stem || "documento") + name.slice(dot).toLowerCase();
}

export function sourceDisplayName(name: string) {
  return name.replace(/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}-/i, "");
}

export function officialSourceUrl(value: string) {
  const url = value.trim().replace(/#page=\d+$/i, "");
  return /^https:\/\/backend-apps\.cne\.gob\.ec\/vi\/api\/Catalogos\/PlanTrabajo\/\d+\/\d+\/\d+$/.test(
    url,
  )
    ? url
    : "";
}

export function officialSourcePageUrl(value: string) {
  const url = value.trim();
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" && /(^|\.)cne\.gob\.ec$/i.test(parsed.hostname)
      ? parsed.toString().replace(/\/$/, "")
      : "";
  } catch {
    return "";
  }
}

function normalizedText(value: string) {
  return value
    .toLocaleLowerCase("es-EC")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

const privateLine =
  /\b\d{9,13}\b|\b\d[\s.-]{1,2}(?:\d[\s.-]?){7,11}\d\b|@|\bc[eé]dula\b|\bfirma(?:do)? electr[oó]nic/i;

export function mergeSourceText(digital: string, scans: string[]) {
  const lines = (text: string) =>
    text
      .split(/\r?\n/)
      .map((line) => line.trim().replace(/\s+/g, " "))
      .filter(
        (line) => line && line !== "[SIN_TEXTO]" && !privateLine.test(line),
      );
  const extracted = lines(digital);
  const digitalText = " " + normalizedText(extracted.join(" ")) + " ";
  const seen = new Set<string>();
  for (const scan of scans) {
    for (const line of lines(scan)) {
      const normalized = normalizedText(line);
      if (
        !normalized ||
        seen.has(normalized) ||
        normalized.startsWith("lee esta pagina escaneada y transcribe") ||
        normalized.startsWith("conserva cifras nombres encabezados") ||
        digitalText.includes(" " + normalized + " ")
      )
        continue;
      seen.add(normalized);
      extracted.push(line);
    }
  }
  return extracted.join("\n");
}

export function sourceImageRegions(
  points: ArrayLike<number>,
  width: number,
  height: number,
) {
  const regions = new Map<
    string,
    { x: number; y: number; width: number; height: number }
  >();
  for (let i = 0; i + 5 < points.length; i += 6) {
    const [x0, y0, x1, y1, x2, y2] = Array.from(
      { length: 6 },
      (_, offset) => points[i + offset],
    );
    const xx = [x0, x1, x2, x1 + x2 - x0];
    const yy = [y0, y1, y2, y1 + y2 - y0];
    const x = Math.max(0, Math.floor(Math.min(...xx) * width));
    const y = Math.max(0, Math.floor(Math.min(...yy) * height));
    const right = Math.min(width, Math.ceil(Math.max(...xx) * width));
    const bottom = Math.min(height, Math.ceil(Math.max(...yy) * height));
    if (right - x < 2 || bottom - y < 2) continue;
    regions.set([x, y, right, bottom].join(":"), {
      x,
      y,
      width: right - x,
      height: bottom - y,
    });
  }
  return [...regions.values()].sort((a, b) => a.y - b.y || a.x - b.x);
}
