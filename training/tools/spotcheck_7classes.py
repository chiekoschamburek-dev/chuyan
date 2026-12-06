import argparse
import json
import os
import time
import urllib.parse
import urllib.request
from pathlib import Path

import numpy as np
import pandas as pd
import tensorflow as tf
import keras

DATASET = "youcefattallah97/minerals-identification-classification"
LIST_URL = f"https://www.kaggle.com/api/v1/datasets/list/{DATASET}?pageSize=200"
DOWNLOAD_URL = f"https://www.kaggle.com/api/v1/datasets/download/{DATASET}?fileName="
CLASSES = [
    "biotite",
    "bornite",
    "chrysocolla",
    "malachite",
    "muscovite",
    "pyrite",
    "quartz",
]
headers = {"User-Agent": "curl/8.23.0", "Accept": "*/*"}


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Spot-check a trained model on one real dataset image per class"
    )
    parser.add_argument(
        "--model", required=True, help="Trained .h5 or .keras file to check"
    )
    parser.add_argument(
        "--class-dict",
        default=None,
        help="class_dict.csv (default: next to the model)",
    )
    parser.add_argument(
        "--out-dir",
        default="spotcheck",
        help="Folder for the downloaded images and spotcheck_report.json",
    )
    return parser.parse_args()


def get_json(url: str) -> dict:
    req = urllib.request.Request(url, headers=headers)
    with urllib.request.urlopen(req, timeout=120) as response:
        return json.load(response)


def collect_candidates() -> dict[str, list[str]]:
    candidates: dict[str, list[str]] = {name: [] for name in CLASSES}
    token = None
    page = 0
    while True:
        url = LIST_URL
        if token:
            url += "&pageToken=" + urllib.parse.quote(token)
        data = get_json(url)
        page += 1
        files = data.get("datasetFiles") or []
        for item in files:
            name = item.get("name") or item.get("nameNullable") or ""
            parts = name.split("/")
            if len(parts) < 3 or not name.startswith("Minet 5640 Images/"):
                continue
            class_name = parts[1]
            if class_name not in candidates:
                continue
            if name.lower().endswith((".jpg", ".jpeg", ".png")):
                if len(candidates[class_name]) < 3:
                    candidates[class_name].append(name)
        print(
            f"page {page}: collected "
            + ", ".join(f"{k}={len(v)}" for k, v in candidates.items()),
            flush=True,
        )
        if all(len(v) >= 1 for v in candidates.values()):
            break
        token = data.get("nextPageToken")
        if not data.get("hasNextPageToken") or not token:
            break
        time.sleep(0.2)
    return candidates


def download(name: str, target: Path) -> bool:
    url = DOWNLOAD_URL + urllib.parse.quote(name)
    req = urllib.request.Request(url, headers=headers)
    try:
        with urllib.request.urlopen(req, timeout=120) as response:
            content = response.read()
    except Exception as exc:  # noqa: BLE001
        print("  download failed:", name, repr(exc))
        return False
    if len(content) < 1000:
        print("  too small:", name, len(content))
        return False
    if not (
        content[:2] == b"\xff\xd8"  # JPEG
        or content[:8] == b"\x89PNG\r\n\x1a\n"  # PNG
    ):
        print("  not a JPEG/PNG:", name, content[:16])
        return False
    target.write_bytes(content)
    print("  downloaded:", name, "->", target, len(content))
    return True


def load_rgb(path: Path) -> np.ndarray:
    raw = tf.io.read_file(str(path))
    image = tf.io.decode_image(
        raw, channels=3, expand_animations=False, dtype=tf.uint8
    )
    image = tf.cast(image, tf.float32)
    image = tf.image.resize(image, (224, 224), method="bilinear")
    return tf.expand_dims(image, 0).numpy()


def main() -> None:
    args = parse_args()
    model_path = Path(args.model)
    class_dict = (
        Path(args.class_dict) if args.class_dict else model_path.with_name("class_dict.csv")
    )
    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)

    candidates = collect_candidates()
    downloaded: dict[str, Path] = {}
    for class_name in CLASSES:
        for name in candidates[class_name]:
            suffix = Path(name).suffix.lower()
            target = out_dir / f"{class_name}{suffix}"
            if download(name, target):
                downloaded[class_name] = target
                break

    classes = (
        pd.read_csv(class_dict)
        .sort_values("class_index")["class"]
        .tolist()
    )
    model = keras.models.load_model(model_path, compile=False)
    print("\nspot-check (one real dataset image per class):")
    print(f"{'true':12s} {'pred':12s} {'p':>7s} {'2nd':12s} {'p2':>7s}  ok")
    report = []
    for class_name in CLASSES:
        path = downloaded.get(class_name)
        if path is None:
            print(f"{class_name:12s} -- no image downloaded --")
            continue
        probabilities = model(load_rgb(path), training=False).numpy()[0]
        order = np.argsort(probabilities)[::-1]
        top1, top2 = int(order[0]), int(order[1])
        row = {
            "true": class_name,
            "file": path.name,
            "top1": classes[top1],
            "p1": float(probabilities[top1]),
            "top2": classes[top2],
            "p2": float(probabilities[top2]),
            "correct": classes[top1] == class_name,
        }
        report.append(row)
        print(
            f"{class_name:12s} {classes[top1]:12s} "
            f"{probabilities[top1]:7.4f} {classes[top2]:12s} "
            f"{probabilities[top2]:7.4f}  {row['correct']}"
        )

    report_path = out_dir / "spotcheck_report.json"
    report_path.write_text(
        json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    print("\nreport:", report_path)
    print("correct:", sum(1 for row in report if row["correct"]), "/", len(report))


if __name__ == "__main__":
    main()