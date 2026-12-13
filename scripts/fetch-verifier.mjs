import { Buffer } from "node:buffer";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { URL } from "node:url";

const manifest = await readFile(
  new URL("./verifier-manifest.json", import.meta.url),
);
const { parts, tokenizer } = JSON.parse(manifest);
const destination = new URL("../apps/web/public/verifier/", import.meta.url);
const registry = new URL("https://verificaec.edge-rag.workers.dev/verifier/");
await mkdir(destination, { recursive: true });

for (const name of [tokenizer, ...parts]) {
  if (!/^[a-f\d]{64}\.(bin|json)$/.test(name))
    throw new Error("Nombre de artefacto inválido");
  const target = new URL(name, destination);
  const expected = name.split(".")[0];
  const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");
  const cached = await readFile(target).catch((error) => {
    if (error.code === "ENOENT") return null;
    throw error;
  });
  if (cached && digest(cached) === expected) continue;
  const response = await globalThis.fetch(new URL(name, registry), {
    redirect: "error",
    signal: globalThis.AbortSignal.timeout(45_000),
  });
  if (!response.ok)
    throw new Error(`No se pudo descargar ${name}: ${response.status}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (digest(bytes) !== expected)
    throw new Error(`SHA-256 incorrecto: ${name}`);
  await writeFile(target, bytes);
}
await writeFile(new URL("manifest.json", destination), manifest);
