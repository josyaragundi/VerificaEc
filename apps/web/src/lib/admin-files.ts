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
