import { useEffect, useRef, useState } from "react";
import { GlobalWorkerOptions, OPS, getDocument } from "pdfjs-dist";
import workerSrc from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import type { Account } from "@/lib/history";
import {
  sourceBucket,
  sourceDisplayName,
  sourceFileAccept,
  sourceObjectName,
  validateSourceFile,
} from "@/lib/admin-files";
import { Icon } from "./Icons";

GlobalWorkerOptions.workerSrc = workerSrc;

type Selection = { file: File; path: string; contentType: string };
type SourceStatus =
  | "uploaded"
  | "linked"
  | "ocr_pending"
  | "processing"
  | "ready"
  | "review_required"
  | "failed"
  | "not_registered";
type DocumentOption = {
  id: string;
  title: string;
  candidateName: string;
  office: string;
  sourceUrl: string;
  pages: number[];
};
type UploadSummary = {
  path: string;
  name: string;
  uploadedAt: string;
  sizeBytes?: number;
  contentType?: string;
  status: SourceStatus;
  documentId?: string;
  documentTitle?: string;
  candidateName?: string;
  uploadedBy?: string;
};
type UploadList =
  { status: "loading" | "error" } | { status: "ready"; files: UploadSummary[] };

const recentLimit = 20;
const dateFormat = new Intl.DateTimeFormat("es-EC", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "America/Guayaquil",
});

const statusLabels: Record<SourceStatus, string> = {
  uploaded: "Subido · pendiente de vincular",
  not_registered: "Subido · falta registrar",
  linked: "Vinculado · pendiente de OCR",
  ocr_pending: "Vinculado · pendiente de OCR",
  processing: "Procesando OCR",
  ready: "Copia oficial verificada",
  review_required: "Transcripción privada",
  failed: "Procesamiento fallido",
};

function normalize(value: string) {
  return value
    .toLocaleLowerCase("es-EC")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

async function documentOptions(
  client: Account["client"],
): Promise<DocumentOption[]> {
  const { data: docs, error } = await client
    .from("documents")
    .select("id,title,office,candidate_id,cne_source_url")
    .eq("processing_status", "ready")
    // The ingestion flow keeps superseded copies for auditability and marks
    // only the current copy as consultable. The admin linker must use the
    // same public set, otherwise old copies appear as duplicate plans.
    .eq("consultation_enabled", true)
    .order("title")
    .limit(100);
  if (error) throw error;
  const rows = (docs ?? []) as Array<{
    id: string;
    title: string;
    office: string;
    candidate_id: string;
    cne_source_url: string;
  }>;
  const ids = [...new Set(rows.map((row) => row.candidate_id))];
  if (!ids.length) return [];
  const { data: candidates, error: candidateError } = await client
    .from("candidates")
    .select("id,name")
    .in("id", ids);
  if (candidateError) throw candidateError;
  const { data: pageRows, error: pageError } = await client
    .from("document_pages")
    .select("document_id,page_number")
    .in(
      "document_id",
      rows.map((row) => row.id),
    );
  if (pageError) throw pageError;
  const pages = new Map<string, number[]>();
  for (const row of (pageRows ?? []) as Array<{
    document_id: string;
    page_number: number;
  }>) {
    const list = pages.get(row.document_id) ?? [];
    list.push(row.page_number);
    pages.set(row.document_id, list);
  }
  const names = new Map(
    ((candidates ?? []) as Array<{ id: string; name: string }>).map((row) => [
      row.id,
      row.name,
    ]),
  );
  return rows.map((row) => ({
    id: row.id,
    title: row.title,
    office: row.office,
    candidateName: names.get(row.candidate_id) ?? row.title,
    sourceUrl: row.cne_source_url,
    pages: (pages.get(row.id) ?? []).sort((a, b) => a - b),
  }));
}

function inferDocument(name: string, options: DocumentOption[]) {
  const haystack = normalize(name).replaceAll(" ", "");
  return options.find((option) => {
    const parts = normalize(option.candidateName).split(" ");
    const surname = parts.slice(-2).join("");
    return (
      (surname.length >= 7 && haystack.includes(surname)) ||
      haystack.includes(normalize(option.candidateName).replaceAll(" ", ""))
    );
  });
}

async function recentUploads(
  client: Account["client"],
  options: DocumentOption[],
): Promise<UploadSummary[]> {
  const storage = client.storage.from(sourceBucket);
  const { data: folders, error } = await storage.list("", {
    sortBy: { column: "name", order: "desc" },
    limit: recentLimit,
  });
  if (error) throw error;

  const recent: UploadSummary[] = [];
  for (const folder of folders) {
    if (folder.id || !/^\d{4}-\d{2}-\d{2}$/.test(folder.name)) continue;
    const { data: files, error: listError } = await storage.list(folder.name, {
      sortBy: { column: "created_at", order: "desc" },
      limit: recentLimit - recent.length,
    });
    if (listError) throw listError;
    for (const file of files) {
      if (file.id && file.created_at) {
        const metadata = file.metadata as
          { size?: number; mimetype?: string } | null | undefined;
        recent.push({
          path: folder.name + "/" + file.name,
          name: sourceDisplayName(file.name),
          uploadedAt: file.created_at,
          sizeBytes: metadata?.size,
          contentType: metadata?.mimetype,
          status: "not_registered",
        });
      }
    }
    if (recent.length === recentLimit) break;
  }
  const paths = recent.map((file) => file.path);
  const { data: rows, error: rowError } = paths.length
    ? await client
        .from("document_source_uploads")
        .select(
          "storage_path,original_name,content_type,size_bytes,document_id,status,uploaded_by",
        )
        .in("storage_path", paths)
    : { data: [], error: null };
  if (rowError) throw rowError;
  const byPath = new Map(
    (
      (rows ?? []) as Array<{
        storage_path: string;
        original_name: string;
        content_type: string;
        size_bytes: number;
        document_id: string | null;
        status: SourceStatus;
        uploaded_by: string | null;
      }>
    ).map((row) => [row.storage_path, row]),
  );
  const byDocument = new Map(options.map((option) => [option.id, option]));
  return recent.map((file) => {
    const row = byPath.get(file.path);
    const option = row?.document_id
      ? byDocument.get(row.document_id)
      : undefined;
    return {
      ...file,
      name: row?.original_name ?? file.name,
      sizeBytes: row?.size_bytes ?? file.sizeBytes,
      contentType: row?.content_type ?? file.contentType,
      status: row?.status ?? file.status,
      documentId: row?.document_id ?? undefined,
      documentTitle: option?.title,
      candidateName: option?.candidateName,
      uploadedBy: row?.uploaded_by ?? undefined,
    };
  });
}

function formatSize(value?: number) {
  if (!value) return "";
  return value < 1_000_000
    ? `${Math.max(1, Math.round(value / 1000))} KB`
    : `${(value / 1_000_000).toFixed(1)} MB`;
}

async function sha256(blob: Blob) {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    await blob.arrayBuffer(),
  );
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

async function matchesOfficialCopy(
  client: Account["client"],
  path: string,
  sourceUrl: string,
) {
  try {
    const [{ data: file, error }, digestResponse] = await Promise.all([
      client.storage.from(sourceBucket).download(path),
      fetch("/api/source-digest?url=" + encodeURIComponent(sourceUrl), {
        cache: "no-store",
      }),
    ]);
    if (error || !file || !digestResponse.ok) return false;
    const digest = (await digestResponse.json()) as { sha256?: string };
    return !!digest.sha256 && digest.sha256 === (await sha256(file));
  } catch {
    return false;
  }
}

const privateLine =
  /\b\d{9,13}\b|\b\d[\s.-]{1,2}(?:\d[\s.-]?){7,11}\d\b|@|\bc[eé]dula\b|\bfirma(?:do)? electr[oó]nic/i;

function cleanOcrText(value: string) {
  return value
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !privateLine.test(line))
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
}

type ExtractedPage = { page: number; text?: string; image?: string };

async function* extractPageBatches(file: File, defaultPage: number) {
  if (file.type === "text/plain" || /\.txt$/i.test(file.name)) {
    yield [{ page: defaultPage, text: await file.text() }];
    return;
  }
  if (file.type.startsWith("image/")) {
    const pageMatch = /(?:p[aá]g(?:ina)?|page)[ _-]?(\d+)/i.exec(file.name);
    const page = pageMatch ? Number(pageMatch[1]) : defaultPage;
    if (!Number.isSafeInteger(page) || page < 1 || page > 999)
      throw new Error("El número de página de la imagen no es válido.");
    const image = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error ?? new Error("read"));
      reader.readAsDataURL(file);
    });
    yield [{ page, image }];
    return;
  }
  if (file.type !== "application/pdf" && !/\.pdf$/i.test(file.name))
    throw new Error("Convierte el documento a PDF para analizarlo.");

  const task = getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
    disableWorkerRendering: true,
  });
  const imageOperators = new Set([
    OPS.paintImageXObject,
    OPS.paintImageXObjectRepeat,
    OPS.paintInlineImageXObject,
    OPS.paintInlineImageXObjectGroup,
  ]);
  try {
    const pdf = await task.promise;
    if (pdf.numPages > 160)
      throw new Error("El análisis admite PDF de hasta 160 páginas.");
    let batch: ExtractedPage[] = [];
    for (let number = 1; number <= pdf.numPages; number++) {
      const page = await pdf.getPage(number);
      const [textContent, operations] = await Promise.all([
        page.getTextContent(),
        page.getOperatorList(),
      ]);
      const text = textContent.items
        .map((item) =>
          "str" in item ? item.str + (item.hasEOL ? "\n" : " ") : "",
        )
        .join("");
      let image: string | undefined;
      if (
        operations.fnArray.some((operation) => imageOperators.has(operation))
      ) {
        const base = page.getViewport({ scale: 1 });
        const viewport = page.getViewport({
          scale: Math.min(2, 2200 / Math.max(base.width, base.height)),
        });
        const canvas = document.createElement("canvas");
        canvas.width = Math.ceil(viewport.width);
        canvas.height = Math.ceil(viewport.height);
        await page.render({
          canvas,
          canvasContext: canvas.getContext("2d")!,
          viewport,
        }).promise;
        image = canvas.toDataURL("image/jpeg", 0.86);
        canvas.width = canvas.height = 1;
      }
      page.cleanup();
      batch.push({ page: number, text, image });
      if (batch.length === 3) {
        yield batch;
        batch = [];
      }
    }
    if (batch.length) yield batch;
  } finally {
    await task.destroy();
  }
}

async function runOcr(image: string, accessToken: string) {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 20_000);
  let response: Response;
  try {
    response = await fetch("/api/ocr", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: "Bearer " + accessToken,
      },
      body: JSON.stringify({ image }),
      signal: controller.signal,
    });
  } finally {
    window.clearTimeout(timeout);
  }
  const body = (await response.json().catch(() => null)) as {
    text?: string;
    error?: string;
  } | null;
  if (!response.ok || typeof body?.text !== "string")
    throw new Error(body?.error ?? "No se pudo transcribir la imagen.");
  return cleanOcrText(body.text);
}

async function processOcr(
  client: Account["client"],
  file: File,
  path: string,
  document: DocumentOption,
) {
  const { data, error } = await client.auth.getSession();
  if (error || !data.session) throw new Error("Vuelve a iniciar sesión.");
  const token = data.session.access_token;
  const pages: Array<{ page: number; text: string }> = [];
  for await (const batch of extractPageBatches(file, document.pages[0] ?? 1)) {
    const processed = await Promise.all(
      batch.map(async ({ page, text, image }) => {
        const digital = cleanOcrText(text ?? "");
        let scanned = "";
        if (image) {
          try {
            scanned = await runOcr(image, token);
          } catch {
            throw new Error(
              `No se pudo completar el OCR de la página ${page}.`,
            );
          }
        }
        const result =
          !scanned || normalize(digital).includes(normalize(scanned))
            ? digital
            : normalize(scanned).includes(normalize(digital))
              ? scanned
              : [digital, scanned].filter(Boolean).join("\n\n");
        return { page, text: result };
      }),
    );
    pages.push(...processed.filter((page) => page.text));
  }
  if (!pages.length)
    throw new Error("No se encontró texto legible en el archivo.");

  const { error: updateError } = await client
    .from("document_source_uploads")
    .update({
      status: "review_required",
      processed_at: new Date().toISOString(),
      error_message: null,
      ocr_pages: pages,
    })
    .eq("storage_path", path)
    .eq("status", "processing");
  if (updateError) throw updateError;
}

export function AdminUpload({ account }: { account: Account }) {
  const input = useRef<HTMLInputElement>(null);
  const [transcript, setTranscript] = useState<{
    path: string;
    pages: Array<{ page: number; text: string }>;
  }>();
  const uploading = useRef(false);
  const [busy, setBusy] = useState(false);
  const [selection, setSelection] = useState<Selection>();
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [list, setList] = useState<UploadList>({ status: "loading" });
  const [documents, setDocuments] = useState<DocumentOption[]>([]);
  const [targets, setTargets] = useState<Record<string, string>>({});
  const [linkingPath, setLinkingPath] = useState("");
  const [processingPath, setProcessingPath] = useState("");
  const [reload, setReload] = useState(0);
  const { client } = account;

  useEffect(() => {
    let active = true;
    void documentOptions(client)
      .then((options) => {
        if (!active) return;
        setDocuments(options);
        return recentUploads(client, options);
      })
      .then((files) => {
        if (active && files) setList({ status: "ready", files });
      })
      .catch(() => {
        if (active) setList({ status: "error" });
      });
    return () => {
      active = false;
    };
  }, [client, reload]);

  function refreshList() {
    setList({ status: "loading" });
    setReload((value) => value + 1);
  }

  function select(files: FileList | null) {
    if (uploading.current || !files?.length) return;
    setError("");
    setSuccess("");
    setSelection(undefined);
    if (files.length !== 1) {
      setError("Selecciona un solo archivo por subida.");
      return;
    }
    const file = files[0];
    const validation = validateSourceFile(file);
    if (validation.error !== undefined) {
      setError(validation.error);
      return;
    }
    const date = new Date().toISOString().slice(0, 10);
    const path =
      date + "/" + crypto.randomUUID() + "-" + sourceObjectName(file.name);
    setSelection({ file, path, contentType: validation.contentType });
  }

  async function upload() {
    if (!selection || uploading.current) return;
    const { file, path, contentType } = selection;
    uploading.current = true;
    setBusy(true);
    setError("");
    setSuccess("");
    try {
      const result = await client.storage
        .from(sourceBucket)
        .upload(path, file, {
          upsert: false,
          contentType,
        });
      if (result.error) throw result.error;
      const inferred = inferDocument(file.name, documents);
      const { error: registrationError } = await client
        .from("document_source_uploads")
        .insert({
          storage_path: path,
          original_name: file.name,
          content_type: contentType,
          size_bytes: file.size,
          document_id: inferred?.id ?? null,
          status: inferred ? "ocr_pending" : "uploaded",
          uploaded_by: account.id,
          linked_at: inferred ? new Date().toISOString() : null,
        });
      const verified =
        !registrationError &&
        !!inferred &&
        (await matchesOfficialCopy(client, path, inferred.sourceUrl));
      if (verified) {
        const { error: readyError } = await client
          .from("document_source_uploads")
          .update({ status: "ready", processed_at: new Date().toISOString() })
          .eq("storage_path", path);
        if (readyError) throw readyError;
        setSuccess(
          `Se guardó, verificó y procesó «${file.name}» con ${inferred?.candidateName}. Ya está listo para el chat.`,
        );
      } else if (registrationError) {
        setSuccess(
          `Se guardó «${file.name}», pero falta registrar su estado. Pulsa Actualizar.`,
        );
      } else if (inferred) {
        setSuccess(`Procesando automáticamente el OCR de «${file.name}»…`);
        await client
          .from("document_source_uploads")
          .update({ status: "processing", error_message: null })
          .eq("storage_path", path);
        try {
          await processOcr(client, file, path, inferred);
          setSuccess(
            `Se analizó «${file.name}». La transcripción está disponible para revisión privada.`,
          );
        } catch {
          await client
            .from("document_source_uploads")
            .update({
              status: "failed",
              error_message:
                "El OCR automático no pudo completar todas las páginas.",
            })
            .eq("storage_path", path);
          setSuccess(
            `Se guardó y vinculó «${file.name}», pero el OCR no pudo completar todas las páginas. Revisa el estado en la lista.`,
          );
        }
      } else {
        setSuccess(
          `Se guardó «${file.name}». Selecciona el plan al que corresponde para vincularlo.`,
        );
      }
      setSelection(undefined);
      refreshList();
    } catch {
      setError(
        "No pudimos confirmar la subida. Revisa la lista o vuelve a intentarlo.",
      );
      refreshList();
    } finally {
      uploading.current = false;
      setBusy(false);
    }
  }

  async function linkFile(file: UploadSummary) {
    const documentId = targets[file.path];
    if (!documentId || linkingPath) return;
    const document = documents.find((doc) => doc.id === documentId);
    if (!document) return;
    setLinkingPath(file.path);
    setError("");
    try {
      const { error: linkError } = await client
        .from("document_source_uploads")
        .upsert(
          {
            storage_path: file.path,
            original_name: file.name,
            content_type: file.contentType ?? "application/octet-stream",
            size_bytes: file.sizeBytes ?? 1,
            document_id: documentId,
            status: "ocr_pending",
            uploaded_by: account.id,
            linked_at: new Date().toISOString(),
          },
          { onConflict: "storage_path" },
        );
      if (linkError) throw linkError;
      setSuccess(
        `Archivo vinculado con ${document.candidateName}. Analizando textos e imágenes…`,
      );
      await analyzeFile(file, document);
    } catch (error) {
      console.error("VerificaEC: fallo al analizar el archivo", error);
      const detail =
        error instanceof Error && error.message
          ? error.message.slice(0, 240)
          : typeof error === "object" && error !== null
            ? JSON.stringify(error).slice(0, 240)
            : String(error ?? "error desconocido");
      await client
        .from("document_source_uploads")
        .update({
          status: "failed",
          error_message: `El análisis automático no pudo completar el archivo: ${detail}`,
        })
        .eq("storage_path", file.path);
      setError(
        "El archivo se vinculó, pero el análisis automático falló. Revisa el estado e inténtalo de nuevo.",
      );
      refreshList();
    } finally {
      setLinkingPath("");
    }
  }

  async function showTranscript(path: string) {
    if (transcript?.path === path) {
      setTranscript(undefined);
      return;
    }
    setError("");
    const { data, error } = await client
      .from("document_source_uploads")
      .select("ocr_pages")
      .eq("storage_path", path)
      .single();
    if (error) setError("No se pudo abrir la transcripción privada.");
    else setTranscript({ path, pages: data.ocr_pages });
  }

  async function analyzeFile(file: UploadSummary, document: DocumentOption) {
    setProcessingPath(file.path);
    try {
      const { error: processingError } = await client
        .from("document_source_uploads")
        .update({ status: "processing", error_message: null })
        .eq("storage_path", file.path);
      if (processingError) throw processingError;
      const { data: blob, error: downloadError } = await client.storage
        .from(sourceBucket)
        .download(file.path);
      if (downloadError || !blob) {
        throw downloadError ?? new Error("download");
      }
      const sourceFile = new File([blob], file.name, {
        type: file.contentType ?? blob.type ?? "application/pdf",
      });
      if (await matchesOfficialCopy(client, file.path, document.sourceUrl)) {
        const { error } = await client
          .from("document_source_uploads")
          .update({ status: "ready", processed_at: new Date().toISOString() })
          .eq("storage_path", file.path);
        if (error) throw error;
        setSuccess("La copia coincide con el PDF oficial del CNE.");
      } else {
        await processOcr(client, sourceFile, file.path, document);
        setSuccess("Transcripción disponible para revisión privada.");
      }
      refreshList();
    } catch (error) {
      console.error("VerificaEC: fallo al analizar el archivo", error);
      const detail =
        error instanceof Error && error.message
          ? error.message.slice(0, 240)
          : typeof error === "object" && error !== null
            ? JSON.stringify(error).slice(0, 240)
            : String(error ?? "error desconocido");
      await client
        .from("document_source_uploads")
        .update({
          status: "failed",
          error_message: `El análisis automático no pudo completar el archivo: ${detail}`,
        })
        .eq("storage_path", file.path);
      setError(
        "El análisis automático no pudo completar el archivo. Revisa el PDF y vuelve a intentarlo.",
      );
      refreshList();
    } finally {
      setProcessingPath("");
    }
  }

  return (
    <>
      <section className="admin-card" aria-labelledby="admin-upload-title">
        <h2 id="admin-upload-title">Subir un archivo fuente</h2>
        <p>
          El archivo se guarda en privado. La aplicación identifica el plan,
          extrae texto y analiza las páginas escaneadas o con imágenes para que
          el chat pueda consultarlo. Si no identifica el plan por el nombre,
          podrás elegirlo manualmente.
        </p>
        <button
          type="button"
          className="admin-dropzone"
          disabled={busy}
          onClick={() => input.current?.click()}
          onDragOver={(event) => event.preventDefault()}
          onDrop={(event) => {
            event.preventDefault();
            select(event.dataTransfer.files);
          }}
        >
          <span className="admin-emblem">
            <Icon name="add" size={23} />
          </span>
          <strong>Selecciona un archivo o arrástralo aquí</strong>
          <small>PDF, DOC, DOCX, TXT, JPG, PNG o WebP · Hasta 50 MB</small>
        </button>
        <input
          ref={input}
          hidden
          type="file"
          accept={sourceFileAccept}
          disabled={busy}
          onChange={(event) => {
            select(event.currentTarget.files);
            event.currentTarget.value = "";
          }}
        />
        {selection && (
          <div className="admin-selection">
            <span>
              <Icon name="plan" /> {selection.file.name}
            </span>
            <div>
              <button
                type="button"
                className="secondary"
                disabled={busy}
                onClick={() => setSelection(undefined)}
              >
                Quitar
              </button>
              <button
                type="button"
                className="primary"
                disabled={busy}
                onClick={() => void upload()}
              >
                {busy ? "Subiendo…" : "Subir archivo"}
              </button>
            </div>
          </div>
        )}
        {busy && <p role="status">Enviando y registrando el archivo.</p>}
        {error && (
          <p className="admin-error" role="alert">
            {error}
          </p>
        )}
        {success && (
          <p className="admin-success" role="status">
            {success}
          </p>
        )}
      </section>
      <section className="admin-card" aria-labelledby="admin-recent-title">
        <div className="admin-section-head">
          <h2 id="admin-recent-title">Archivos recibidos y su estado</h2>
          <button
            aria-label="Actualizar archivos"
            type="button"
            className="secondary"
            onClick={refreshList}
            disabled={list.status === "loading"}
          >
            <Icon name="retry" /> Actualizar
          </button>
        </div>
        <p>
          Los archivos que aparecen como «Procesado y listo» ya alimentan el
          chat. Los estados pendientes o fallidos requieren revisar el archivo.
        </p>
        {list.status === "loading" && (
          <p role="status">Consultando almacenamiento y vínculos…</p>
        )}
        {list.status === "error" && (
          <p role="alert">
            No pudimos consultar los archivos. Pulsa Actualizar para intentarlo
            de nuevo.
          </p>
        )}
        {list.status === "ready" &&
          (list.files.length ? (
            <ul className="admin-files">
              {list.files.map((file) => {
                const canLink =
                  file.status === "uploaded" ||
                  file.status === "not_registered";
                const linkedDocument = file.documentId
                  ? documents.find(
                      (document) => document.id === file.documentId,
                    )
                  : undefined;
                const canAnalyze =
                  !!linkedDocument &&
                  ["linked", "ocr_pending", "failed"].includes(file.status);
                return (
                  <li key={file.path} className="admin-upload-row">
                    <div className="admin-upload-info">
                      <span>
                        <Icon name="plan" /> {file.name}
                      </span>
                      <small>
                        {dateFormat.format(new Date(file.uploadedAt))}
                        {file.sizeBytes
                          ? ` · ${formatSize(file.sizeBytes)}`
                          : ""}
                      </small>
                      {file.uploadedBy === account.id && (
                        <small>Subido por ti</small>
                      )}
                      <strong
                        className={`admin-file-status status-${file.status}`}
                      >
                        {statusLabels[file.status]}
                      </strong>
                      {file.candidateName && (
                        <small>
                          Plan vinculado: {file.candidateName}
                          {file.documentTitle ? ` · ${file.documentTitle}` : ""}
                        </small>
                      )}
                    </div>
                    {canLink && (
                      <div className="admin-link-control">
                        <label>
                          <span className="sr-only">Plan de {file.name}</span>
                          <select
                            value={targets[file.path] ?? ""}
                            onChange={(event) =>
                              setTargets((current) => ({
                                ...current,
                                [file.path]: event.target.value,
                              }))
                            }
                          >
                            <option value="">Vincular con un plan…</option>
                            {documents.map((document) => (
                              <option key={document.id} value={document.id}>
                                {document.candidateName} · {document.office}
                              </option>
                            ))}
                          </select>
                        </label>
                        <button
                          type="button"
                          className="secondary"
                          disabled={
                            !targets[file.path] || linkingPath === file.path
                          }
                          onClick={() => void linkFile(file)}
                        >
                          {linkingPath === file.path
                            ? "Guardando…"
                            : "Vincular"}
                        </button>
                      </div>
                    )}
                    {file.status === "review_required" && (
                      <div>
                        <button
                          type="button"
                          className="secondary"
                          aria-expanded={transcript?.path === file.path}
                          onClick={() => void showTranscript(file.path)}
                        >
                          {transcript?.path === file.path
                            ? "Ocultar transcripción"
                            : "Ver transcripción"}
                        </button>
                        {transcript?.path === file.path &&
                          transcript.pages.map(({ page, text }) => (
                            <details key={page}>
                              <summary>Página {page}</summary>
                              <p>{text}</p>
                            </details>
                          ))}
                      </div>
                    )}
                    {canAnalyze && (
                      <button
                        type="button"
                        className="secondary"
                        disabled={processingPath === file.path}
                        onClick={() => void analyzeFile(file, linkedDocument)}
                      >
                        {processingPath === file.path
                          ? "Analizando…"
                          : "Analizar ahora"}
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          ) : (
            <p>Todavía no hay archivos subidos desde el panel.</p>
          ))}
      </section>
    </>
  );
}
