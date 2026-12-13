"""Inferencia aislada del modelo piloto de verificación documental."""

import json
from pathlib import Path


def encode_pairs(model_dir: Path, pairs: list[tuple[str, str]], threads: int = 6):
    """Codifica evidencia y afirmación usando XLM-RoBERTa congelado."""
    import numpy as np
    import torch
    from transformers import AutoModel, AutoTokenizer

    torch.set_num_threads(threads)
    tokenizer = AutoTokenizer.from_pretrained(model_dir, local_files_only=True)
    encoder = AutoModel.from_pretrained(model_dir, use_safetensors=True, local_files_only=True).eval()
    texts = list(dict.fromkeys(text for pair in pairs for text in pair))
    vectors = {}
    with torch.inference_mode():
        for offset in range(0, len(texts), 8):
            batch = texts[offset:offset + 8]
            tokens = tokenizer(batch, padding=True, truncation=True, max_length=160,
                               return_tensors="pt", return_special_tokens_mask=True)
            mask = tokens["attention_mask"].bool() & ~tokens.pop("special_tokens_mask").bool()
            hidden = encoder(**tokens).last_hidden_state
            pooling = (hidden * mask.unsqueeze(-1)).sum(dim=1) / mask.sum(dim=1).clamp_min(1).unsqueeze(-1)
            pooled = torch.nn.functional.normalize(pooling, dim=1).cpu().numpy()
            vectors.update(zip(batch, pooled, strict=True))

    evidence = np.stack([vectors[premise] for premise, _ in pairs])
    claims = np.stack([vectors[claim] for _, claim in pairs])
    return np.concatenate((evidence, claims, np.abs(evidence - claims), evidence * claims), axis=1)


def decide(labels, scores, threshold: float, min_margin: float) -> dict:
    """Entrega un dictamen experimental o se abstiene con puntuación ambigua."""
    first, second = sorted(range(len(scores)), key=lambda index: scores[index], reverse=True)[:2]
    predicted = labels[first]
    confidence = float(scores[first])
    abstained = confidence < threshold or confidence - float(scores[second]) < min_margin
    return {"label": "insufficient_evidence" if abstained else predicted,
            "predicted": predicted, "confidence": confidence, "abstained": abstained}


def verify_claim(artifact: Path, model_dir: Path, evidence: str, claim: str) -> dict:
    """Clasifica un par sin consultar ni modificar el catálogo electoral."""
    if not evidence.strip() or not claim.strip():
        return {"label": "insufficient_evidence", "confidence": 0.0, "abstained": True}
    head, scores = score_pilot(artifact, model_dir, [(evidence, claim)])
    return decide(head["labels"], scores[0], head["threshold"], head["min_margin"])


def score_pilot(artifact: Path, model_dir: Path, pairs: list[tuple[str, str]]):
    """Evalúa un lote con la cabeza piloto y el codificador local verificado."""
    import numpy as np

    head = json.loads(artifact.read_text(encoding="utf-8"))
    if head["encoder_revision"] != (model_dir / "revision.txt").read_text(encoding="utf-8").strip():
        raise ValueError("La revisión del codificador no coincide con la del clasificador")
    features = encode_pairs(model_dir, pairs)
    logits = features @ np.asarray(head["weights"]).T + np.asarray(head["intercept"])
    exp = np.exp(logits - logits.max(axis=1, keepdims=True))
    return head, exp / exp.sum(axis=1, keepdims=True)


def score_multilingual_nli(model_dir: Path, pairs: list[tuple[str, str]], threads: int = 6):
    """Predice la relación entre premisa e hipótesis usando mDeBERTa con pesos locales."""
    import numpy as np
    import torch
    from transformers import AutoModelForSequenceClassification, AutoTokenizer

    torch.set_num_threads(threads)
    tokenizer = AutoTokenizer.from_pretrained(model_dir, local_files_only=True)
    model = AutoModelForSequenceClassification.from_pretrained(
        model_dir, use_safetensors=True, local_files_only=True,
    ).eval()
    names = {"entailment": "supported", "contradiction": "contradicted", "neutral": "insufficient_evidence"}
    config_labels = model.config.id2label
    if set(config_labels.values()) != set(names):
        raise ValueError("Etiquetas NLI inesperadas en el modelo de comparación")
    labels = [names[config_labels[index]] for index in range(len(names))]
    scores = []
    with torch.inference_mode():
        for offset in range(0, len(pairs), 8):
            premises, claims = zip(*pairs[offset:offset + 8], strict=True)
            tokens = tokenizer(list(premises), list(claims), padding=True, truncation=True,
                               max_length=256, return_tensors="pt")
            scores.append(model(**tokens).logits.softmax(dim=1).cpu().numpy())
    return labels, np.concatenate(scores, axis=0)
