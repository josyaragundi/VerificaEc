"""Convierte la revisión local de mDeBERTa en archivos de inferencia para la web."""

from hashlib import sha256
import json
from pathlib import Path
import re

MODEL = Path("data/verifier/mdeberta-xnli")
OUTPUT = Path("apps/web/public/verifier")
REVISION = "8adb042d524ecd5c26d3e3ba0e3fbcf7e2d0864c"
PART_BYTES = 16 * 1024 * 1024


def compact_vocabulary() -> tuple[dict, list[int]]:
    """Conserva los subtokens del corpus y las piezas frecuentes del alfabeto español."""
    from tokenizers import Tokenizer

    source = MODEL / "tokenizer.json"
    tokenizer = Tokenizer.from_file(str(source))
    config = json.loads(source.read_bytes())
    vocab = config["model"]["vocab"]
    keep = set(range(260))  # tokens especiales y representación por bytes
    alphabet = re.compile(r"[a-zA-ZáéíóúñüÁÉÍÓÚÑÜ0-9▁]+")
    for index, (word, _) in enumerate(vocab):
        if len(word) == 1 or (index < 50000 and alphabet.fullmatch(word)):
            keep.add(index)
    for path in sorted(Path("data/cne").glob("plan_*.sql")):
        for line in path.read_text(encoding="utf-8").splitlines():
            if line.startswith("('"):
                keep.update(tokenizer.encode(line, add_special_tokens=False).ids)
    indices = sorted(keep)
    config["model"]["vocab"] = [vocab[i] for i in indices]
    mask = next(token for token in config["added_tokens"] if token["content"] == "[MASK]")
    mask["id"] = len(indices)
    return config, indices


def compress_weights(original: Path, output: Path) -> None:
    """Cuantiza por canal solo los pesos para mantener las activaciones en float32."""
    import numpy as np
    import onnx
    from onnx import helper, numpy_helper

    graph_model = onnx.load(original)
    graph = graph_model.graph
    nodes = []
    for weight in list(graph.initializer):
        if len(weight.dims) != 2 or weight.data_type != onnx.TensorProto.FLOAT:
            continue
        values = numpy_helper.to_array(weight)
        if values.size < 32768:
            continue
        axis = 0 if "embedding" in weight.name else 1
        scale = np.maximum(np.max(np.abs(values), axis=1 - axis), 1e-9) / 127
        packed = np.rint(values / np.expand_dims(scale, 1 - axis)).astype(np.int8)
        name = weight.name
        graph.initializer.remove(weight)
        graph.initializer.extend([numpy_helper.from_array(packed, name + ".q"),
                                  numpy_helper.from_array(scale, name + ".scale")])
        nodes.append(helper.make_node("DequantizeLinear", [name + ".q", name + ".scale"],
                                      [name], axis=axis))
    graph.node.extend(nodes)
    for _ in nodes:
        graph.node.insert(0, graph.node.pop())
    onnx.checker.check_model(graph_model)
    onnx.save(graph_model, output)


def main() -> None:
    import torch
    from transformers import AutoModelForSequenceClassification

    if (MODEL / "revision.txt").read_text().strip() != REVISION:
        raise ValueError("Revisión del modelo inesperada")
    torch.set_num_threads(4)
    config, indices = compact_vocabulary()
    model = AutoModelForSequenceClassification.from_pretrained(
        MODEL, use_safetensors=True, local_files_only=True, dtype=torch.float32,
    ).eval()
    if model.config.id2label != {0: "entailment", 1: "neutral", 2: "contradiction"}:
        raise ValueError("Etiquetas NLI incompatibles")
    embeddings = model.deberta.embeddings.word_embeddings
    weights = embeddings.weight.detach()[indices + [250101]]
    model.deberta.embeddings.word_embeddings = torch.nn.Embedding.from_pretrained(weights, padding_idx=0)
    del embeddings

    class Verifier(torch.nn.Module):
        def __init__(self, classifier):
            super().__init__()
            self.classifier = classifier

        def forward(self, ids, mask):
            return self.classifier(input_ids=ids, attention_mask=mask).logits

    folder = MODEL.parent / "web-export"
    folder.mkdir(exist_ok=True)
    original = folder / "model.onnx"
    quantized = folder / "int8.onnx"
    example = torch.ones((1, 32), dtype=torch.long)
    with torch.no_grad():
        torch.onnx.export(
            Verifier(model).eval(), (example, example.clone()), original,
            input_names=["ids", "mask"], output_names=["logits"], opset_version=18,
            dynamic_axes={"ids": {1: "tokens"}, "mask": {1: "tokens"}}, dynamo=False,
        )
    del model
    compress_weights(original, quantized)
    package_model(quantized, config)


def package_model(quantized: Path, config: dict) -> None:
    OUTPUT.mkdir(parents=True, exist_ok=True)
    parts = []
    with quantized.open("rb") as stream:
        while data := stream.read(PART_BYTES):
            name = sha256(data).hexdigest() + ".bin"
            (OUTPUT / name).write_bytes(data)
            parts.append(name)
    tokenizer = json.dumps(config, ensure_ascii=False, separators=(",", ":")).encode()
    tokenizer_name = sha256(tokenizer).hexdigest() + ".json"
    (OUTPUT / tokenizer_name).write_bytes(tokenizer)
    manifest = {"revision": REVISION, "parts": parts, "bytes": quantized.stat().st_size,
                "tokenizer": tokenizer_name}
    (OUTPUT / "manifest.json").write_text(json.dumps(manifest), encoding="utf-8")
    print(len(config["model"]["vocab"]), "subtokens", manifest["bytes"], "bytes")
    for stale in OUTPUT.glob("*.bin"):
        if re.fullmatch(r"[0-9a-f]{64}", stale.stem) and stale.name not in parts:
            stale.unlink()


if __name__ == "__main__":
    main()
