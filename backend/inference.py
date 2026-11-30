import csv
import os
from collections.abc import Callable
from dataclasses import dataclass
from hashlib import file_digest
from io import BytesIO
from pathlib import Path

from PIL import Image
from pydantic import BaseModel, Field

from .download_model import DEFAULT_MODEL_DIR, verify_model_files


class Prediction(BaseModel):
    mineral: str = Field(min_length=1)
    score: float | None = Field(default=None, ge=0, le=1)
    model_version: str = Field(min_length=1)


Predictor = Callable[[bytes], Prediction | None]


@dataclass(frozen=True)
class ClassMap:
    labels: tuple[str, ...]
    size: tuple[int, int]


def predict(image: bytes) -> Prediction | None:
    """Accept a normalized JPEG. Return None while no model is configured."""
    return None


def read_class_map(path: Path) -> ClassMap:
    labels: dict[int, str] = {}
    sizes: set[tuple[int, int]] = set()
    with path.open(encoding="utf-8-sig", newline="") as csv_file:
        rows = csv.DictReader(csv_file, strict=True)
        try:
            for row in rows:
                index = int(row["class_index"])
                label = row["class"].strip()
                if index in labels or not label:
                    raise ValueError("Duplicate class index or empty label")
                labels[index] = label
                sizes.add((int(row["width"]), int(row["height"])))
                if float(row["scale by"]) != 1 or float(row["Offset"]) != 0:
                    raise ValueError("The model must accept RGB pixel values without external rescaling")
        except (KeyError, TypeError, AttributeError, ValueError, csv.Error) as exc:
            raise ValueError(f"Invalid class map {path} at line {rows.line_num}: {exc}") from exc

    if not labels or sorted(labels) != list(range(len(labels))) or len(set(labels.values())) != len(labels):
        raise ValueError(f"Class map {path} must contain distinct labels at indices 0 through N-1")
    if len(sizes) != 1 or min(next(iter(sizes))) <= 0:
        raise ValueError(f"Class map {path} must contain one positive image width and height")
    return ClassMap(tuple(labels[index] for index in range(len(labels))), next(iter(sizes)))


def load_configured_predictor() -> Predictor:
    configured_path = os.getenv("CHUYAN_MODEL_PATH")
    if not configured_path:
        if not DEFAULT_MODEL_DIR.exists():
            return predict
        return load_keras_predictor(*verify_model_files(DEFAULT_MODEL_DIR))
    model_path = Path(configured_path).expanduser()
    configured_classes = os.getenv("CHUYAN_MODEL_CLASS_DICT")
    classes_path = (
        Path(configured_classes).expanduser()
        if configured_classes
        else model_path.with_name("class_dict.csv")
    )
    return load_keras_predictor(model_path, classes_path)


def load_keras_predictor(model_path: Path, classes_path: Path) -> Predictor:
    if not model_path.is_file():
        raise FileNotFoundError(f"Mineral recognition model not found: {model_path}")
    class_map = read_class_map(classes_path)
    try:
        import numpy as np
        from tensorflow import keras
    except ImportError as exc:
        raise RuntimeError("Install backend/requirements-model.txt to enable model inference") from exc

    model = keras.models.load_model(model_path, compile=False)
    width, height = class_map.size
    if model.input_shape != (None, height, width, 3) or model.output_shape != (
        None,
        len(class_map.labels),
    ):
        raise ValueError("Model input size or output classes do not match the class map")

    with model_path.open("rb") as model_file:
        fingerprint = file_digest(model_file, "sha256")
    fingerprint.update(classes_path.read_bytes())
    model_version = f"{model_path.stem}@{fingerprint.hexdigest()[:12]}"

    def infer(image: bytes) -> Prediction:
        with Image.open(BytesIO(image)) as source:
            rgb = source.convert("RGB").resize(class_map.size, Image.Resampling.BILINEAR)
            pixels = np.asarray(rgb, dtype=np.float32)
        scores = np.asarray(model(pixels[None, ...], training=False))[0]
        if not np.isfinite(scores).all() or not np.isclose(scores.sum(), 1, atol=1e-4):
            raise ValueError("Model output is not a finite probability distribution")
        index = int(scores.argmax())
        return Prediction(
            mineral=class_map.labels[index],
            score=float(scores[index]),
            model_version=model_version,
        )

    return infer
