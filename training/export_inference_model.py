#!/usr/bin/env python3
"""
Export a trained model for deployment: same weights, no optimizer state.

train_minet_v2.py saves the Adamax slot variables together with the weights
(~226 MB for DenseNet-201). The model that backend/download_model.py fetches
from Hugging Face is the same network re-saved without them (~77 MB); every
weight tensor is unchanged.

Example:
    python export_inference_model.py --model out/DenseNet_201-minerals-0.93.h5

    python export_inference_model.py --model out/DenseNet_201-minerals-0.93.h5 --out-dir dist
"""

from __future__ import annotations

import argparse
import shutil
from pathlib import Path

from tensorflow import keras


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Export a trained model without optimizer state"
    )
    parser.add_argument(
        "--model",
        required=True,
        help="Trained .h5 or .keras file written by train_minet_v2.py",
    )
    parser.add_argument(
        "--out-dir",
        default=None,
        help="Output folder (default: next to the model)",
    )
    return parser.parse_args()


def export_inference_model(
    model_path: Path, out_dir: Path
) -> tuple[Path, Path | None]:
    """Save model_path without optimizer state and copy a sibling class_dict.csv."""
    model = keras.models.load_model(model_path, compile=False)
    out_dir.mkdir(parents=True, exist_ok=True)
    stem = model_path.stem.removesuffix("-inference")
    saved_model = out_dir / f"{stem}-inference.h5"
    model.save(str(saved_model), include_optimizer=False)
    print(f"Model saved to {saved_model}", flush=True)

    class_dict = model_path.with_name("class_dict.csv")
    class_dict_copy = out_dir / class_dict.name
    copied_dict = None
    if class_dict.is_file() and class_dict.resolve() != class_dict_copy.resolve():
        copied_dict = shutil.copy2(class_dict, class_dict_copy)
        print(f"Copied {copied_dict}", flush=True)
    return saved_model, copied_dict


def main() -> None:
    args = parse_args()
    model_path = Path(args.model).expanduser()
    if not model_path.is_file():
        raise SystemExit(f"Model file not found: {model_path}")
    out_dir = Path(args.out_dir) if args.out_dir else model_path.parent
    export_inference_model(model_path, out_dir)


if __name__ == "__main__":
    main()
