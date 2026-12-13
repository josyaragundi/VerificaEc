"""Reconocimiento local de texto escaneado para su revisión documental."""

from pathlib import Path


def recognize_text(pdf: Path, pages: list[int], model_root: Path, rotation: int = 0) -> dict[str, list[str]]:
    """Devuelve líneas candidatas a transcripción, identificadas por página física."""
    import numpy as np
    import pymupdf
    from rapidocr import ModelType, OCRVersion, RapidOCR

    engine = RapidOCR(params={
        "Global.model_root_dir": str(model_root.resolve()),
        "Global.use_cls": False,
        "EngineConfig.onnxruntime.intra_op_num_threads": 4,
        "EngineConfig.onnxruntime.inter_op_num_threads": 1,
        "Rec.lang_type": "latin",
        "Rec.model_type": ModelType.MOBILE,
        "Rec.ocr_version": OCRVersion.PPOCRV5,
    })
    output = {}
    with pymupdf.open(pdf) as document:
        for page in pages:
            if not 1 <= page <= len(document):
                raise ValueError(f"Página fuera del documento: {page}")
            matrix = pymupdf.Matrix(160 / 72, 160 / 72).prerotate(rotation)
            pixmap = document[page - 1].get_pixmap(matrix=matrix, colorspace=pymupdf.csRGB)
            rgb = np.frombuffer(pixmap.samples, dtype=np.uint8).reshape(pixmap.height, pixmap.width, 3)
            result = engine(rgb[:, :, ::-1].copy())
            output[str(page)] = list(result.txts or ())
    return output
