import { useEffect, useRef, useState } from "react";
import {
  mergeSourceText,
  officialSourcePageUrl,
  officialSourceUrl,
  sourceBucket,
  validateSourceFile,
} from "@/lib/admin-files";
import {
  analysisLease,
  analyzeSource,
  downloadOfficialSource,
  openSource,
  publishSource,
  recentSources,
  sourceCatalog,
  sourceError,
  verifySource,
  type SourceCatalog,
  type SourceDocument,
  type SourceStatus,
  type SourceUpload,
  type SourceVerification,
} from "@/lib/admin-sources";
import type { Account } from "@/lib/history";
import type { SourcePage } from "@/lib/source-ocr";
import { Icon } from "./Icons";

type Review = {
  upload: SourceUpload;
  plan: SourceDocument;
  pages: SourcePage[];
  verification?: SourceVerification;
  revision: string | null;
};

const statusLabels: Record<SourceStatus, string> = {
  uploaded: "Pendiente de vincular",
  not_registered: "Pendiente de vincular",
  linked: "Pendiente de análisis",
  ocr_pending: "Pendiente de análisis",
  processing: "Analizando",
  ready: "Disponible en el chat",
  review_required: "Análisis guardado · requiere reintento",
  failed: "El análisis se interrumpió",
};
const verificationLabels: Record<SourceVerification, string> = {
  matching: "La copia coincide con el PDF oficial del CNE.",
  different:
    "La copia difiere del original. Coteja el texto y la numeración de las páginas con el PDF oficial.",
  unavailable:
    "La comprobación automática del CNE no estuvo disponible. El contenido se conserva para reintentar el análisis.",
};
const methods = {
  digital: "Texto digital",
  ocr: "Escaneo · OCR",
  mixed: "Texto e imágenes · OCR",
  empty: "Sin texto legible",
};
const dates = new Intl.DateTimeFormat("es-EC", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "America/Guayaquil",
});
const provinces = [
  "Azuay",
  "Bolívar",
  "Cañar",
  "Carchi",
  "Chimborazo",
  "Cotopaxi",
  "El Oro",
  "Esmeraldas",
  "Galápagos",
  "Guayas",
  "Imbabura",
  "Loja",
  "Los Ríos",
  "Manabí",
  "Morona Santiago",
  "Napo",
  "Orellana",
  "Pastaza",
  "Pichincha",
  "Santa Elena",
  "Santo Domingo de los Tsáchilas",
  "Sucumbíos",
  "Tungurahua",
  "Zamora Chinchipe",
];
const dignities = [
  "Prefectura",
  "Alcaldía",
  "Concejalía urbana",
  "Concejalía rural",
  "Vocalía de junta parroquial",
  "Asambleísta provincial",
  "Asambleísta nacional",
  "Presidencia y vicepresidencia",
  "Otra dignidad",
];
const consultationDate = new Date().toLocaleDateString("en-CA", {
  timeZone: "America/Guayaquil",
});

export function AdminUpload({
  account,
  onPublish,
}: {
  account: Account;
  onPublish: () => void;
}) {
  const { client } = account;
  const input = useRef<HTMLInputElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const reviewHeading = useRef<HTMLHeadingElement>(null);
  const busy = useRef(false);
  const [progress, setProgress] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [catalog, setCatalog] = useState<SourceCatalog>();
  const [uploads, setUploads] = useState<SourceUpload[]>();
  const [loadError, setLoadError] = useState(false);
  const [revision, setRevision] = useState(0);
  const [selection, setSelection] = useState<{ file: File; path: string }>();
  const [existing, setExisting] = useState<SourceUpload>();
  const [link, setLink] = useState("");
  const [sourcePageLink, setSourcePageLink] = useState("");
  const [review, setReview] = useState<Review>();
  const [selectedPages, setSelectedPages] = useState<number[]>([]);
  const [edits, setEdits] = useState<Record<number, string>>({});
  const [confirmed, setConfirmed] = useState(false);
  const sourcePage = officialSourcePageUrl(sourcePageLink);
  const officialUrl = officialSourceUrl(link);
  const matchingPlan = catalog?.documents.find(
    (document) =>
      (officialUrl &&
        (document.official_pdf_url === officialUrl ||
          document.cne_source_url === officialUrl)) ||
      (sourcePage && document.official_source_page_url === sourcePage),
  );

  useEffect(() => {
    let active = true;
    Promise.all([sourceCatalog(client), recentSources(client)])
      .then(([options, files]) => {
        if (!active) return;
        setCatalog(options);
        setUploads(files);
        setLoadError(false);
      })
      .catch(() => {
        if (active) setLoadError(true);
      });
    return () => {
      active = false;
    };
  }, [client, revision]);

  const reviewPath = review?.upload.storage_path;
  useEffect(() => {
    if (reviewPath) reviewHeading.current?.focus();
  }, [reviewPath]);

  function refresh() {
    setRevision((value) => value + 1);
  }

  function select(files: FileList | null) {
    if (busy.current || !files?.length) return;
    setError("");
    setNotice("");
    const file = files[0];
    const result = validateSourceFile(file);
    if (
      files.length !== 1 ||
      result.error ||
      result.contentType !== "application/pdf"
    ) {
      setError(result.error ?? "Selecciona un solo archivo PDF.");
      return;
    }
    setExisting(undefined);
    setSelection({
      file,
      path:
        new Date().toISOString().slice(0, 10) +
        "/" +
        crypto.randomUUID() +
        "-documento.pdf",
    });
  }

  function showReview(next?: Review) {
    setReview(next);
    setSelectedPages([]);
    setEdits({});
    setConfirmed(false);
  }

  async function run(
    label: string,
    action: () => Promise<void>,
    fallback: string,
  ) {
    if (busy.current) return;
    busy.current = true;
    setError("");
    setNotice("");
    setProgress(label);
    try {
      await action();
    } catch (error) {
      setError(sourceError(error, fallback));
    } finally {
      busy.current = false;
      setProgress("");
      refresh();
    }
  }

  async function analyze(
    upload: SourceUpload,
    plan: SourceDocument,
    file?: File,
  ) {
    setProgress("Analizando el PDF…");
    const analysis = await analyzeSource(client, upload, plan, file, (page) =>
      setProgress(`Páginas analizadas hasta la ${page}…`),
    );
    const pages = analysis.pages
      .filter((page) => page.text.trim())
      .map((page) => page.page);
    if (!pages.length)
      throw new Error("El PDF no contiene texto legible para el chat.");
    const published = await publishSource(
      client,
      upload.storage_path,
      pages,
      analysis.revision,
      (count) =>
        setProgress(`Indexando todo el contenido: ${count} fragmentos…`),
    );
    setNotice(
      `${plan.title} quedó analizado e incorporado al chat con ${published.pages.length} páginas completas.` +
        (published.semantic
          ? ""
          : " La búsqueda por palabras quedó activa mientras se recuperan los vectores semánticos."),
    );
    showReview(undefined);
  }

  async function submit(fields: FormData) {
    if (!sourcePage) {
      setError("Registra la URL de la página oficial del CNE.");
      return;
    }
    if (!selection?.file && !existing && !officialUrl) {
      setError(
        "Selecciona una copia local o registra la URL directa del PDF oficial del CNE.",
      );
      return;
    }
    await run(
      "Guardando el PDF en privado…",
      async () => {
        let upload = existing;
        let file = selection?.file;
        if (!upload) {
          const name =
            "Plan-CNE-" +
            (officialUrl || sourcePage).split("/").slice(-2).join("-") +
            ".pdf";
          const path =
            selection?.path ??
            new Date().toISOString().slice(0, 10) +
              "/" +
              crypto.randomUUID() +
              "-documento.pdf";
          if (!file && officialUrl) {
            setProgress("Descargando el PDF oficial…");
            file = new File(
              [await downloadOfficialSource(client, officialUrl)],
              name,
              { type: "application/pdf" },
            );
          }
          if (!file)
            throw new Error(
              "Selecciona la copia local del PDF porque el CNE no publicó un enlace directo.",
            );
          const { error } = await client.storage
            .from(sourceBucket)
            .upload(path, file, {
              contentType: "application/pdf",
              upsert: true,
            });
          if (error)
            throw new Error(
              "No se pudo guardar el PDF. Revisa su tamaño y vuelve a intentarlo.",
            );
          upload = {
            storage_path: path,
            original_name: file.name,
            content_type: "application/pdf",
            size_bytes: file.size,
            created_at: new Date().toISOString(),
            document_id: null,
            status: "not_registered",
          };
          setExisting(upload);
          setSelection(undefined);
        }
        const registrationArgs = {
          p_path: upload.storage_path,
          p_name: upload.original_name,
          p_type: upload.content_type,
          p_bytes: upload.size_bytes,
          p_source_page_url: sourcePage,
          p_official_pdf_url: officialUrl || null,
          p_title: fields.get("title"),
          p_candidate: null,
          p_candidate_name: fields.get("candidateName"),
          p_office: fields.get("office"),
          p_election_name: fields.get("electionName"),
          p_province_name: fields.get("provinceName"),
          p_canton_name: fields.get("cantonName") || null,
          p_organization: fields.get("organization"),
          p_published_on: fields.get("publishedOn") || null,
          p_consulted_on: fields.get("consultedOn"),
        };
        const { data: documentId, error } = await client.rpc(
          "register_document_source_v3",
          registrationArgs,
        );
        if (error) throw error;
        const { data: plan, error: planError } = await client
          .from("documents")
          .select(
            "id,title,candidate_id,cne_source_url,official_source_page_url,official_pdf_url,published_on,consulted_on,source_page",
          )
          .eq("id", documentId)
          .single();
        if (planError || !plan)
          throw new Error(
            "El PDF se guardó. Actualiza la lista para abrir el plan vinculado.",
          );
        const { data: registered, error: registrationError } = await client
          .from("document_source_uploads")
          .select("status,analysis_started_at")
          .eq("storage_path", upload.storage_path)
          .single();
        if (registrationError) throw registrationError;
        setExisting(undefined);
        setSourcePageLink("");
        setLink("");
        form.current?.reset();
        await analyze(
          { ...upload, ...registered, document_id: documentId },
          plan,
          file,
        );
      },
      "La carga se interrumpió. Puedes continuar desde la lista de documentos.",
    );
  }

  async function openReview(upload: SourceUpload, plan: SourceDocument) {
    await run(
      "Abriendo transcripción…",
      async () => {
        const { data, error } = await client
          .from("document_source_uploads")
          .select("ocr_pages,source_verification,processed_at")
          .eq("storage_path", upload.storage_path)
          .single();
        if (error) throw error;
        showReview({
          upload,
          plan,
          pages: data.ocr_pages,
          verification: data.source_verification,
          revision: data.processed_at,
        });
      },
      "No se pudo abrir la transcripción privada.",
    );
  }

  async function checkSource(current: Review) {
    await run(
      "Comprobando el enlace del CNE…",
      async () => {
        const verification = await verifySource(
          client,
          await openSource(client, current.upload),
          current.plan.official_pdf_url ?? current.plan.cne_source_url,
        );
        const { error } = await client
          .from("document_source_uploads")
          .update({ source_verification: verification })
          .eq("storage_path", current.upload.storage_path)
          .eq("status", "review_required");
        if (error) throw error;
        setReview({ ...current, verification });
      },
      "No se pudo comprobar el enlace oficial.",
    );
  }

  async function publish(current: Review) {
    await run(
      "Preparando páginas para el chat…",
      async () => {
        let processedAt = current.revision;
        if (Object.keys(edits).length) {
          const pages = current.pages.map((page) =>
            Object.hasOwn(edits, page.page)
              ? { ...page, text: mergeSourceText(edits[page.page], []) }
              : page,
          );
          if (
            pages.some(
              ({ page, text }) => selectedPages.includes(page) && !text,
            )
          )
            throw new Error(
              "Las páginas seleccionadas deben conservar texto programático.",
            );
          const next = new Date().toISOString();
          let save = client
            .from("document_source_uploads")
            .update({ ocr_pages: pages, processed_at: next })
            .eq("storage_path", current.upload.storage_path)
            .eq("status", "review_required");
          save = processedAt
            ? save.eq("processed_at", processedAt)
            : save.is("processed_at", null);
          const { data, error } = await save.select("id").maybeSingle();
          if (error || !data)
            throw new Error(
              "La transcripción cambió. Ábrela otra vez para continuar.",
            );
          processedAt = next;
          setReview({ ...current, pages, revision: next });
          setEdits({});
        }
        const result = await publishSource(
          client,
          current.upload.storage_path,
          selectedPages,
          processedAt,
          (count) => setProgress(`Indexando ${count} fragmentos…`),
        );
        showReview(undefined);
        onPublish();
        setNotice(
          `${current.plan.title} está disponible en el chat con ${result.pages.length} ${result.pages.length === 1 ? "página cotejada" : "páginas cotejadas"}.` +
            (result.semantic
              ? ""
              : " Parte del contenido se recupera mediante búsqueda por palabras."),
        );
      },
      "No se pudieron publicar las páginas. La revisión sigue guardada.",
    );
  }

  const waiting = !!progress;
  return (
    <>
      <section className="admin-card" aria-labelledby="admin-upload-title">
        <h2 id="admin-upload-title">Registrar documento electoral</h2>
        <p>
          Incorporación de fuentes al corpus RAG. Sube el PDF o impórtalo desde
          el CNE. El análisis toma todo el contenido, lee el texto digital y
          aplica OCR a las partes escaneadas para incorporarlo automáticamente
          al chat.
        </p>
        <form
          ref={form}
          className="admin-import-form"
          onSubmit={(event) => {
            event.preventDefault();
            void submit(new FormData(event.currentTarget));
          }}
        >
          <fieldset disabled={waiting}>
            <label className="admin-field">
              <span>URL de la página oficial del CNE *</span>
              <input
                type="url"
                required
                  value={sourcePageLink}
                  onChange={(event) => setSourcePageLink(event.target.value)}
                  placeholder="https://www.cne.gob.ec/…"
                aria-describedby="admin-source-help"
              />
            </label>
            <small id="admin-source-help">
              Página del CNE donde se publica o referencia la fuente.
            </small>
            <label className="admin-field">
              <span>URL directa del PDF oficial (si existe)</span>
              <input
                type="url"
                value={link}
                onChange={(event) => setLink(event.target.value)}
                placeholder="https://backend-apps.cne.gob.ec/…/PlanTrabajo/…"
              />
              <small>
                Si no existe, selecciona una copia local del PDF.
              </small>
            </label>
            {matchingPlan && (
              <p className="admin-linked-plan">
                Fuente ya registrada: {matchingPlan.title}
              </p>
            )}
            {sourcePage && catalog ? (
              <>
                <label className="admin-field">
                  <span>Título del documento *</span>
                  <input name="title" required minLength={3} maxLength={220} />
                </label>
                <label className="admin-field">
                  <span>Provincia *</span>
                  <select name="provinceName" required defaultValue="">
                    <option value="">Selecciona una provincia</option>
                    {provinces.map((province) => (
                      <option key={province} value={province}>
                        {province}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="admin-field">
                  <span>Cantón</span>
                  <input name="cantonName" maxLength={140} placeholder="Opcional" />
                </label>
                <label className="admin-field">
                  <span>Dignidad *</span>
                  <select name="office" required defaultValue="">
                    <option value="">Selecciona una dignidad</option>
                    {dignities.map((dignity) => (
                      <option key={dignity} value={dignity}>
                        {dignity}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="admin-field">
                  <span>Nombre de la candidatura *</span>
                  <input name="candidateName" required minLength={2} maxLength={160} />
                </label>
                <label className="admin-field">
                  <span>Proceso electoral *</span>
                  <input
                    name="electionName"
                    required
                    minLength={2}
                    maxLength={180}
                    placeholder="Elecciones seccionales 2027"
                  />
                </label>
                <label className="admin-field">
                  <span>Organización política</span>
                  <input name="organization" maxLength={160} />
                </label>
                <label className="admin-field">
                  <span>Fecha de publicación</span>
                  <input name="publishedOn" type="date" />
                </label>
                <label className="admin-field">
                  <span>Fecha de consulta *</span>
                  <input
                    name="consultedOn"
                    type="date"
                    required
                    defaultValue={consultationDate}
                    max={consultationDate}
                  />
                </label>
              </>
            ) : null}
            {selection || existing ? (
              <div className="admin-selection">
                <span>
                  <Icon name="plan" />
                  {selection?.file.name ?? existing?.original_name}
                </span>
                <button
                  type="button"
                  className="secondary"
                  onClick={() => {
                    setSelection(undefined);
                    setExisting(undefined);
                  }}
                >
                  Quitar archivo
                </button>
              </div>
            ) : (
              <button
                type="button"
                className="admin-dropzone"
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
                <strong>Seleccionar o arrastrar PDF</strong>
                <small>Hasta 50 MB y 160 páginas</small>
              </button>
            )}
            <input
              ref={input}
              hidden
              type="file"
              accept=".pdf,application/pdf"
              onChange={(event) => {
                select(event.currentTarget.files);
                event.currentTarget.value = "";
              }}
            />
            <button
              type="submit"
              className="primary"
              disabled={!catalog || !sourcePage ? true : undefined}
            >
              {selection || existing
                ? "Analizar PDF"
                : "Importar y analizar desde el CNE"}
            </button>
          </fieldset>
        </form>
        {progress && (
          <p className="admin-progress" role="status">
            {progress}
          </p>
        )}
        {error && (
          <p className="admin-error" role="alert">
            {error}
          </p>
        )}
        {notice && (
          <p className="admin-success" role="status">
            {notice}
          </p>
        )}
      </section>
      {review && (
        <section
          className="admin-card"
          aria-labelledby="admin-review-title"
          aria-busy={waiting}
        >
          <h2 ref={reviewHeading} tabIndex={-1} id="admin-review-title">
            Revisar páginas para el chat
          </h2>
          <p>
            <strong>{review.plan.title}</strong>
          </p>
          <p>
            <a
              href={review.plan.official_source_page_url}
              target="_blank"
              rel="noreferrer"
            >
              Abrir fuente oficial del CNE <Icon name="outward" size={14} />
            </a>
          </p>
          <p>
            {review.verification
              ? verificationLabels[review.verification]
              : "Comprueba el enlace oficial para continuar."}
          </p>
          {(!review.verification || review.verification === "unavailable") && (
            <button
              type="button"
              className="secondary"
              disabled={waiting}
              onClick={() => void checkSource(review)}
            >
              Comprobar enlace oficial
            </button>
          )}
          <p>
            {review.pages.length}{" "}
            {review.pages.length === 1
              ? "página analizada"
              : "páginas analizadas"}
            . Selecciona las páginas con propuestas que coincidan con el
            original.
          </p>
          <fieldset className="admin-review-pages" disabled={waiting}>
            {review.pages.map(({ page, text, method }) => (
              <div key={page} className="admin-review-page">
                <label>
                  <input
                    type="checkbox"
                    checked={selectedPages.includes(page)}
                    disabled={!text && !edits[page]?.trim()}
                    onChange={(event) => {
                      setConfirmed(false);
                      setSelectedPages((pages) =>
                        event.target.checked
                          ? [...pages, page]
                          : pages.filter((value) => value !== page),
                      );
                    }}
                  />
                  Publicar página {page}
                </label>
                <details>
                  <summary>
                    {method ? methods[method] : "Ver transcripción"}
                  </summary>
                  <textarea
                    aria-label={`Transcripción de la página ${page}`}
                    rows={6}
                    value={edits[page] ?? text}
                    onChange={(event) => {
                      setConfirmed(false);
                      setEdits((previous) => ({
                        ...previous,
                        [page]: event.target.value,
                      }));
                    }}
                  />
                </details>
              </div>
            ))}
          </fieldset>
          <label className="admin-review-confirm">
            <input
              type="checkbox"
              checked={confirmed}
              disabled={waiting || !selectedPages.length}
              onChange={(event) => setConfirmed(event.target.checked)}
            />
            Verifiqué las páginas con el original y confirmé que contienen
            propuestas sin datos personales.
          </label>
          <div className="admin-review-actions">
            <button
              type="button"
              className="primary"
              disabled={waiting || !confirmed}
              onClick={() => void publish(review)}
            >
              Publicar en el chat
              {selectedPages.length ? ` (${selectedPages.length})` : ""}
            </button>
            <button
              type="button"
              className="secondary"
              disabled={waiting}
              onClick={() => showReview(undefined)}
            >
              Revisar más tarde
            </button>
          </div>
          {waiting && <p role="status">{progress}</p>}
          {error && (
            <p className="admin-error" role="alert">
              {error}
            </p>
          )}
        </section>
      )}
      <section className="admin-card" aria-labelledby="admin-recent-title">
        <div className="admin-section-head">
          <h2 id="admin-recent-title">Historial de importaciones</h2>
          <button
            type="button"
            className="secondary"
            disabled={waiting}
            onClick={refresh}
          >
            <Icon name="retry" /> Actualizar
          </button>
        </div>
        {loadError ? (
          <p role="alert">
            No se pudo cargar la lista. Pulsa Actualizar para reintentar.
          </p>
        ) : !uploads ? (
          <p role="status">Cargando documentos…</p>
        ) : !uploads.length ? (
          <p>Todavía no hay archivos importados desde el panel.</p>
        ) : (
          <ul className="admin-files">
            {uploads.map((upload) => {
              const plan = catalog?.documents.find(
                (document) => document.id === upload.document_id,
              );
              const orphan =
                !plan && ["uploaded", "not_registered"].includes(upload.status);
              const retry =
                ["linked", "ocr_pending", "failed"].includes(upload.status) ||
                (upload.status === "ready" && !upload.published_pages) ||
                (upload.status === "processing" &&
                  (!upload.analysis_started_at ||
                    Date.now() - Date.parse(upload.analysis_started_at) >=
                      analysisLease));
              return (
                <li key={upload.storage_path} className="admin-upload-row">
                  <div className="admin-upload-info">
                    <span>
                      <Icon name="plan" />
                      {upload.original_name}
                    </span>
                    <small>{dates.format(new Date(upload.created_at))}</small>
                    <strong
                      className={`admin-file-status status-${upload.status}`}
                    >
                      {upload.status === "ready" && !upload.published_pages
                        ? "Copia oficial cotejada"
                        : statusLabels[upload.status]}
                    </strong>
                    {plan && <small>{plan.title}</small>}
                    {upload.error_message && upload.status === "failed" && (
                      <small>{upload.error_message}</small>
                    )}
                  </div>
                  {orphan && (
                    <button
                      type="button"
                      className="secondary"
                      disabled={waiting}
                      onClick={() => {
                        setSelection(undefined);
                        setExisting(upload);
                        form.current
                          ?.querySelector<HTMLInputElement>("input[type=url]")
                          ?.focus();
                      }}
                    >
                      Vincular con el CNE
                    </button>
                  )}
                  {plan && upload.status === "review_required" && (
                    <button
                      type="button"
                      className="secondary"
                      disabled={waiting}
                      onClick={() => void openReview(upload, plan)}
                    >
                      Revisar páginas
                    </button>
                  )}
                  {plan && retry && (
                    <button
                      type="button"
                      className="secondary"
                      disabled={waiting}
                      onClick={() =>
                        void run(
                          "Abriendo archivo…",
                          () => analyze(upload, plan),
                          "No se pudo completar el análisis.",
                        )
                      }
                    >
                      {upload.status === "linked" ||
                      upload.status === "ocr_pending" ||
                      upload.status === "ready"
                        ? "Analizar PDF"
                        : "Reintentar análisis"}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </>
  );
}
