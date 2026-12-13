"""Prueba de humo de los módulos que forman el esqueleto de Python."""

from importlib import import_module

import pytest


@pytest.mark.parametrize(
    ("module_name", "function_name"),
    [
        ("ingestion", "ingest_documents"),
        ("ocr", "recognize_text"),
        ("preprocessing", "preprocess_documents"),
        ("dataset", "build_dataset"),
        ("training", "train_verifier"),
        ("inference", "verify_claim"),
        ("evaluation", "evaluate_system"),
    ],
)
def test_module_imports_without_processing_data(module_name, function_name):
    module = import_module(f"python.{module_name}")

    assert callable(getattr(module, function_name))
