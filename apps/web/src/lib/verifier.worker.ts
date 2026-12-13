import { Tokenizer } from "@huggingface/tokenizers";
import * as ort from "onnxruntime-web/wasm";
import wasmUrl from "onnxruntime-web/ort-wasm-simd-threaded.wasm?url";
import { decideRelation, type Verdict } from "./semantic";

ort.env.wasm.numThreads = 1;
ort.env.wasm.wasmPaths = { wasm: new URL(wasmUrl, self.location.href).href };

async function asset(name: string) {
  if (!/^[a-f0-9]{64}\.(bin|json)$/.test(name))
    throw new Error("Archivo inválido");
  const response = await fetch("/verifier/" + name, { cache: "force-cache" });
  if (!response.ok) throw new Error("Descarga incompleta");
  const data = await response.arrayBuffer();
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", data));
  const hash = Array.from(digest, (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
  if (hash !== name.split(".")[0]) throw new Error("Modelo incompleto");
  return data;
}

async function loadModel() {
  const response = await fetch("/verifier/manifest.json", {
    cache: "no-cache",
  });
  if (!response.ok) throw new Error("Modelo no disponible");
  const manifest: { tokenizer: string; bytes: number; parts: string[] } =
    await response.json();
  const config = JSON.parse(
    new TextDecoder().decode(await asset(manifest.tokenizer)),
  );
  const tokenizer = new Tokenizer(config, {});
  const data = new Uint8Array(manifest.bytes);
  let offset = 0;
  for (const name of manifest.parts) {
    const part = new Uint8Array(await asset(name));
    data.set(part, offset);
    offset += part.byteLength;
    self.postMessage({
      status:
        "Preparando el modelo · " +
        Math.round((100 * offset) / data.length) +
        "%",
    });
  }
  if (offset !== data.length) throw new Error("Modelo incompleto");
  const session = await ort.InferenceSession.create(data, {
    executionProviders: ["wasm"],
  });
  return { session, tokenizer };
}

let model: Awaited<ReturnType<typeof loadModel>> | undefined;

self.onmessage = async (
  event: MessageEvent<{ claim: string; excerpts: string[] }>,
) => {
  try {
    model ??= await loadModel();
    const { claim, excerpts } = event.data;
    const verdicts: Verdict[] = [];
    for (const excerpt of excerpts) {
      self.postMessage({
        status: `Comparando fragmento ${verdicts.length + 1} de ${excerpts.length}…`,
      });
      const { ids } = model.tokenizer.encode(excerpt, { text_pair: claim });
      if (ids.length > 256 || ids.filter((id) => id === 2).length !== 2) {
        verdicts.push("insufficient_evidence");
        continue;
      }
      const dims = [1, ids.length];
      const outputs = await model.session.run({
        ids: new ort.Tensor("int64", BigInt64Array.from(ids, BigInt), dims),
        mask: new ort.Tensor(
          "int64",
          new BigInt64Array(ids.length).fill(1n),
          dims,
        ),
      });
      verdicts.push(
        decideRelation(excerpt, claim, outputs.logits.data as Float32Array),
      );
    }
    self.postMessage({ verdicts });
  } catch {
    self.postMessage({ failed: true });
  }
};
