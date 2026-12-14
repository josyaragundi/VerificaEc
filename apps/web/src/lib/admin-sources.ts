import { sourceBucket, sourceDisplayName } from "./admin-files";
import type { Account } from "./history";
import type { SourcePage } from "./source-ocr";

export type SourceStatus =
  | "uploaded"
  | "linked"
  | "ocr_pending"
  | "processing"
  | "ready"
  | "review_required"
  | "failed"
  | "not_registered";
export type SourceVerification = "matching" | "different" | "unavailable";
export type SourceUpload = {
  storage_path: string;
  original_name: string;
  created_at: string;
  content_type: string;
  size_bytes: number;
  document_id: string | null;
  status: SourceStatus;
  error_message?: string;
  source_verification?: SourceVerification;
  analysis_started_at?: string;
  published_pages?: number[];
};
export type SourceDocument = {
  id: string;
  title: string;
  candidate_id: string;
  cne_source_url: string;
  official_source_page_url: string;
  official_pdf_url: string | null;
  published_on: string | null;
  consulted_on: string;
  source_page: number;
};
export type SourceCatalog = {
  documents: SourceDocument[];
  candidates: { id: string; name: string; office: string }[];
  elections: { id: string; name: string }[];
  jurisdictions: { id: string; name: string; kind: string }[];
};
type Client = Account["client"];
const recentLimit = 20;
export const analysisLease = 15 * 60_000;

export function sourceError(error: unknown, fallback: string) {
  if (
    error instanceof Error &&
    error.name !== "AbortError" &&
    error.name !== "TimeoutError"
  )
    return error.message;
  if (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === "P0001" &&
    "message" in error &&
    typeof error.message === "string"
  )
    return error.message;
  return fallback;
}

export async function sourceCatalog(client: Client): Promise<SourceCatalog> {
  const [documents, candidates, elections, jurisdictions] = await Promise.all([
    client
      .from("documents")
      .select(
        "id,title,candidate_id,cne_source_url,official_source_page_url,official_pdf_url,published_on,consulted_on,source_page",
      )
      .order("consultation_enabled", { ascending: false })
      .order("created_at", { ascending: false }),
    client.from("candidates").select("id,name,office").order("name"),
    client
      .from("elections")
      .select("id,name")
      .order("election_date", { ascending: false }),
    client.from("jurisdictions").select("id,name,kind").order("name"),
  ]);
  for (const result of [documents, candidates, elections, jurisdictions]) {
    if (result.error) throw result.error;
  }
  return {
    documents: documents.data ?? [],
    candidates: candidates.data ?? [],
    elections: elections.data ?? [],
    jurisdictions: jurisdictions.data ?? [],
  };
}

export async function recentSources(client: Client): Promise<SourceUpload[]> {
  const storage = client.storage.from(sourceBucket);
  const [{ data, error }, { data: folders, error: listError }] =
    await Promise.all([
      client
        .from("document_source_uploads")
        .select(
          "storage_path,original_name,created_at,content_type,size_bytes,document_id,status,error_message,source_verification,analysis_started_at,published_pages",
        )
        .order("created_at", { ascending: false })
        .limit(recentLimit),
      storage.list("", {
        sortBy: { column: "name", order: "desc" },
        limit: recentLimit,
      }),
    ]);
  if (error) throw error;
  const registered = (data ?? []) as SourceUpload[];
  if (listError) return registered;

  // Recupera cargas de versiones anteriores que guardaron el archivo antes de registrar sus metadatos.
  const cutoff =
    registered.length === recentLimit
      ? registered[recentLimit - 1].created_at.slice(0, 10)
      : "";
  const dates = folders.filter(
    ({ name, id }) => !id && /^\d{4}-\d{2}-\d{2}$/.test(name) && name >= cutoff,
  );
  const folderFiles = await Promise.all(
    dates.map(async ({ name }) => ({
      folder: name,
      files:
        (
          await storage.list(name, {
            sortBy: { column: "created_at", order: "desc" },
            limit: recentLimit,
          })
        ).data ?? [],
    })),
  );
  const paths = new Set(registered.map((upload) => upload.storage_path));
  const received = [...registered];
  for (const { folder, files } of folderFiles) {
    for (const file of files) {
      const path = folder + "/" + file.name;
      if (!file.id || !file.created_at || paths.has(path)) continue;
      if (cutoff && file.created_at <= registered[recentLimit - 1].created_at)
        continue;
      received.push({
        storage_path: path,
        original_name: sourceDisplayName(file.name),
        created_at: file.created_at,
        content_type:
          typeof file.metadata?.mimetype === "string"
            ? file.metadata.mimetype
            : "application/octet-stream",
        size_bytes: Number(file.metadata?.size) || 1,
        document_id: null,
        status: "not_registered",
      });
    }
  }
  return received
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))
    .slice(0, recentLimit);
}

export async function adminToken(client: Client) {
  const { data, error } = await client.auth.getSession();
  if (error || !data.session)
    throw new Error("Vuelve a iniciar sesión para continuar.");
  return data.session.access_token;
}

export async function downloadOfficialSource(client: Client, url: string) {
  const response = await fetch(
    "/api/source-pdf?url=" + encodeURIComponent(url),
    {
      headers: { authorization: "Bearer " + (await adminToken(client)) },
      signal: AbortSignal.timeout(45_000),
    },
  );
  if (!response.ok)
    throw new Error(
      "El CNE no devolvió el PDF. Comprueba el enlace o selecciona una copia local.",
    );
  return await response.blob();
}

export async function verifySource(
  client: Client,
  file: Blob,
  url: string,
): Promise<SourceVerification> {
  try {
    const token = await adminToken(client);
    const [response, digest] = await Promise.all([
      fetch("/api/source-digest?url=" + encodeURIComponent(url), {
        headers: { authorization: "Bearer " + token },
        signal: AbortSignal.timeout(45_000),
      }),
      file
        .arrayBuffer()
        .then((bytes) => crypto.subtle.digest("SHA-256", bytes)),
    ]);
    if (!response.ok) return "unavailable";
    const { sha256 } = (await response.json()) as { sha256?: string };
    if (!sha256) return "unavailable";
    const local = [...new Uint8Array(digest)]
      .map((byte) => byte.toString(16).padStart(2, "0"))
      .join("");
    return local === sha256 ? "matching" : "different";
  } catch {
    return "unavailable";
  }
}

export async function openSource(client: Client, upload: SourceUpload) {
  const { data, error } = await client.storage
    .from(sourceBucket)
    .download(upload.storage_path);
  if (error || !data)
    throw new Error(
      "No se pudo abrir el archivo en el almacenamiento privado.",
    );
  const type =
    upload.content_type === "application/octet-stream"
      ? data.type
      : upload.content_type;
  return new File([data], upload.original_name, { type });
}

export async function analyzeSource(
  client: Client,
  upload: SourceUpload,
  plan: SourceDocument,
  file: File | undefined,
  report: (page: number) => void,
): Promise<{
  pages: SourcePage[];
  verification: SourceVerification;
  revision: string;
}> {
  const started = new Date().toISOString();
  let lease = started;
  let claim = client
    .from("document_source_uploads")
    .update({
      status: "processing",
      analysis_started_at: started,
      error_message: null,
    })
    .eq("storage_path", upload.storage_path)
    .eq("status", upload.status);
  if (upload.status === "processing") {
    if (
      upload.analysis_started_at &&
      Date.now() - Date.parse(upload.analysis_started_at) < analysisLease
    )
      throw new Error(
        "El PDF ya se está analizando. Actualiza la lista para ver su estado.",
      );
    claim = upload.analysis_started_at
      ? claim.eq("analysis_started_at", upload.analysis_started_at)
      : claim.is("analysis_started_at", null);
  }
  const { data, error } = await claim.select("id").maybeSingle();
  if (error || !data)
    throw new Error(
      "El estado del archivo cambió. Actualiza la lista antes de reintentar.",
    );
  try {
    const [source, { analyzeSourceFile }] = await Promise.all([
      file ?? openSource(client, upload),
      import("./source-ocr"),
    ]);
    const verifying = plan.official_pdf_url
      ? verifySource(client, source, plan.official_pdf_url)
      : Promise.resolve<SourceVerification>("matching");
    const pages = await analyzeSourceFile(
      source,
      plan.source_page,
      () => adminToken(client),
      async (page) => {
        report(page);
        if (Date.now() - Date.parse(lease) < 45_000) return;
        const next = new Date().toISOString();
        const renewed = await client
          .from("document_source_uploads")
          .update({ analysis_started_at: next })
          .eq("id", data.id)
          .eq("analysis_started_at", lease)
          .select("id")
          .maybeSingle();
        if (renewed.error || !renewed.data)
          throw new Error("El análisis se interrumpió. Vuelve a intentarlo.");
        lease = next;
      },
    );
    const verification = await verifying;
    const revision = new Date().toISOString();
    const saved = await client
      .from("document_source_uploads")
      .update({
        status: "review_required",
        ocr_pages: pages,
        source_verification: verification,
        processed_at: revision,
        error_message: null,
      })
      .eq("id", data.id)
      .eq("analysis_started_at", lease)
      .select("id")
      .maybeSingle();
    if (saved.error || !saved.data)
      throw new Error(
        "No se pudo guardar la transcripción. Vuelve a intentar el análisis.",
      );
    return { pages, verification, revision };
  } catch (error) {
    await client
      .from("document_source_uploads")
      .update({
        status: "failed",
        error_message: sourceError(
          error,
          "No se pudo analizar el archivo.",
        ).slice(0, 240),
      })
      .eq("id", data.id)
      .eq("analysis_started_at", lease)
      .eq("status", "processing");
    throw error;
  }
}

export async function publishSource(
  client: Client,
  path: string,
  pages: number[],
  revision: string | null,
  report: (count: number) => void,
) {
  const vectors: Record<string, number[]> = {};
  let semantic = true;
  const size = 16;
  let offset = 0;
  try {
    for (;;) {
      const { data, error } = await client
        .rpc("reviewed_source_fragments", { p_path: path, p_pages: pages })
        .order("page_number")
        .order("chunk_index")
        .range(offset, offset + size - 1);
      if (error) throw error;
      const chunks = data as {
        page_number: number;
        chunk_index: number;
        content: string;
      }[];
      if (!chunks.length) break;
      const response = await fetch("/api/source-embeddings", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: "Bearer " + (await adminToken(client)),
        },
        body: JSON.stringify({ text: chunks.map(({ content }) => content) }),
        signal: AbortSignal.timeout(45_000),
      });
      if (!response.ok) throw new Error("embeddings");
      const result = (await response.json()) as { vectors: number[][] };
      if (result.vectors.length !== chunks.length)
        throw new Error("embeddings");
      chunks.forEach(({ page_number, chunk_index }, i) => {
        vectors[page_number + ":" + chunk_index] = result.vectors[i];
      });
      offset += chunks.length;
      report(offset);
      if (chunks.length < size) break;
    }
  } catch {
    semantic = false;
  }
  const { data, error } = await client.rpc("publish_document_source", {
    p_path: path,
    p_pages: pages,
    p_revision: revision,
    p_vectors: vectors,
  });
  if (error) throw error;
  return { pages: data as number[], semantic };
}
