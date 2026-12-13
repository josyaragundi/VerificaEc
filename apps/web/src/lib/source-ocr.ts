import { GlobalWorkerOptions, OPS, getDocument } from "pdfjs-dist";
import workerSrc from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { mergeSourceText, sourceImageRegions } from "./admin-files";

GlobalWorkerOptions.workerSrc = workerSrc;

export type SourcePage = {
  page: number;
  text: string;
  method?: "digital" | "ocr" | "mixed" | "empty";
};
type ExtractedPage = { page: number; text: string; images: string[] };

const imageOperators = new Set<number>([
  OPS.paintImageMaskXObject,
  OPS.paintImageMaskXObjectGroup,
  OPS.paintImageMaskXObjectRepeat,
  OPS.paintImageXObject,
  OPS.paintImageXObjectRepeat,
  OPS.paintInlineImageXObject,
  OPS.paintInlineImageXObjectGroup,
]);

async function* extractPages(file: File, defaultPage: number) {
  if (file.type === "text/plain") {
    yield { page: defaultPage, text: await file.text(), images: [] };
    return;
  }
  if (file.type.startsWith("image/")) {
    const pageMatch = /(?:p[aá]g(?:ina)?|page)[ _-]?(\d+)/i.exec(file.name);
    const page = pageMatch ? Number(pageMatch[1]) : defaultPage;
    if (!Number.isSafeInteger(page) || page < 1 || page > 999)
      throw new Error("El número de página de la imagen no es válido.");
    const bitmap = await createImageBitmap(file);
    const canvas = document.createElement("canvas");
    const scale = Math.min(1, 2200 / Math.max(bitmap.width, bitmap.height));
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    try {
      canvas
        .getContext("2d")!
        .drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      yield { page, text: "", images: [canvas.toDataURL("image/jpeg", 0.86)] };
    } finally {
      bitmap.close();
      canvas.width = canvas.height = 1;
    }
    return;
  }
  if (file.type !== "application/pdf" && !/\.pdf$/i.test(file.name))
    throw new Error("Convierte el archivo a PDF para analizarlo.");

  const task = getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
    disableWorkerRendering: true,
  });
  try {
    const pdf = await task.promise;
    if (pdf.numPages > 160)
      throw new Error("El análisis admite PDF de hasta 160 páginas.");
    for (let number = 1; number <= pdf.numPages; number++) {
      const page = await pdf.getPage(number);
      const images: string[] = [];
      try {
        const [textContent, operations] = await Promise.all([
          page.getTextContent(),
          page.getOperatorList(),
        ]);
        const text = textContent.items
          .map((item) =>
            "str" in item ? item.str + (item.hasEOL ? "\n" : " ") : "",
          )
          .join("");
        const hasDigital = /[\p{L}\p{N}]/u.test(text);
        const hasImages = operations.fnArray.some((op) =>
          imageOperators.has(op),
        );
        if (hasImages || (!hasDigital && operations.fnArray.length)) {
          const base = page.getViewport({ scale: 1 });
          const viewport = page.getViewport({
            scale: Math.min(3, 2200 / Math.max(base.width, base.height)),
          });
          const canvas = document.createElement("canvas");
          canvas.width = Math.ceil(viewport.width);
          canvas.height = Math.ceil(viewport.height);
          const render = page.render({
            canvas,
            canvasContext: canvas.getContext("2d")!,
            viewport,
            recordImages: hasImages && hasDigital,
          });
          try {
            await render.promise;
            const regions = sourceImageRegions(
              render.imageCoordinates ?? [],
              canvas.width,
              canvas.height,
            );
            if (!hasDigital || !regions.length || regions.length > 6) {
              images.push(canvas.toDataURL("image/jpeg", 0.86));
            } else {
              for (const region of regions) {
                const crop = document.createElement("canvas");
                const scale = Math.min(
                  2,
                  2200 / Math.max(region.width, region.height),
                );
                crop.width = Math.ceil(region.width * scale);
                crop.height = Math.ceil(region.height * scale);
                crop
                  .getContext("2d")!
                  .drawImage(
                    canvas,
                    region.x,
                    region.y,
                    region.width,
                    region.height,
                    0,
                    0,
                    crop.width,
                    crop.height,
                  );
                images.push(crop.toDataURL("image/jpeg", 0.86));
                crop.width = crop.height = 1;
              }
            }
          } finally {
            canvas.width = canvas.height = 1;
          }
        }
        yield { page: number, text, images };
      } finally {
        page.cleanup();
      }
    }
  } finally {
    await task.destroy();
  }
}

async function ocrImage(image: string, token: string) {
  const response = await fetch("/api/ocr", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: "Bearer " + token,
    },
    body: JSON.stringify({ image }),
    signal: AbortSignal.timeout(100_000),
  });
  const result = (await response.json().catch(() => null)) as {
    text?: string;
    error?: string;
  } | null;
  if (!response.ok || typeof result?.text !== "string")
    throw new Error(result?.error ?? "No se pudo transcribir la imagen.");
  return result.text;
}

export async function analyzeSourceFile(
  file: File,
  defaultPage: number,
  accessToken: () => Promise<string>,
  onProgress: (page: number) => Promise<void>,
) {
  const pages: SourcePage[] = [];
  let batch: ExtractedPage[] = [];
  async function analyzeBatch() {
    const token = batch.some(({ images }) => images.length)
      ? await accessToken()
      : "";
    const results = await Promise.all(
      batch.map(async ({ page, text, images }): Promise<SourcePage> => {
        const scanned: string[] = [];
        for (const image of images) {
          try {
            scanned.push(await ocrImage(image, token));
          } catch {
            throw new Error(
              `El OCR de la página ${page} no terminó. Vuelve a intentar el análisis.`,
            );
          }
        }
        const merged = mergeSourceText(text, scanned);
        const digital = !!mergeSourceText(text, []);
        return {
          page,
          text: merged,
          method: merged
            ? images.length
              ? digital
                ? "mixed"
                : "ocr"
              : "digital"
            : "empty",
        };
      }),
    );
    pages.push(...results);
    await onProgress(results.at(-1)!.page);
  }
  for await (const page of extractPages(file, defaultPage)) {
    batch.push(page);
    if (batch.length === 3) {
      await analyzeBatch();
      batch = [];
    }
  }
  if (batch.length) await analyzeBatch();
  if (!pages.some(({ text }) => text))
    throw new Error("No se encontró texto legible en el archivo.");
  return pages;
}
