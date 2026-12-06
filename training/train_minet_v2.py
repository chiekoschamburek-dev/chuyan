#!/usr/bin/env python3
"""
Retrain the Minet v2 DenseNet-201 classifier and save the model + class_dict.csv.

This is a Keras 3 / tf.data port of the original Kaggle notebook
"densenet-201-first-contribution". It keeps the original architecture,
data split, augmentation and optimizer, but:

- applies DenseNet's ImageNet preprocessing inside the model, so the saved
  model still accepts raw 0-255 pixels (class_dict.csv stays scale=1/offset=0);
- freezes the DenseNet backbone for the first 3 epochs (head-only), then
  unfreezes it and fine-tunes at lr=1e-4;
- uses ReduceLROnPlateau + EarlyStopping instead of the original LRA
  callback, which early-stopped after epoch 4 in practice;
- drops the activity/bias L1 regularizers that destabilized training;
- disables XLA JIT to avoid a multi-minute first-step compile.

Kaggle example:
    python train_minet_v2.py

Local example:
    python train_minet_v2.py --data-dir "D:/data/Minet 5640 Images" --out-dir out

Smoke test (1 epoch, a few images per class):
    python train_minet_v2.py --smoke
"""

from __future__ import annotations

import argparse
import glob
import json
import os
import sys
from pathlib import Path

os.environ.setdefault("TF_CPP_MIN_LOG_LEVEL", "2")

import numpy as np
import pandas as pd
import tensorflow as tf
import keras
from sklearn.metrics import accuracy_score, classification_report, confusion_matrix
from sklearn.model_selection import train_test_split

IMG_SIZE = (224, 224)
SEED = 123
DEFAULT_BATCH_SIZE = 32
EXPECTED_CLASSES = [
    "biotite",
    "bornite",
    "chrysocolla",
    "malachite",
    "muscovite",
    "pyrite",
    "quartz",
]


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Retrain Minet v2 DenseNet-201")
    parser.add_argument(
        "--data-dir",
        default=None,
        help="Path to the 'Minet 5640 Images' folder (auto-detected on Kaggle).",
    )
    parser.add_argument(
        "--out-dir",
        default=None,
        help="Output folder (default: /kaggle/working, else ./minet_v2_output).",
    )
    parser.add_argument("--epochs", type=int, default=30)
    parser.add_argument("--batch-size", type=int, default=DEFAULT_BATCH_SIZE)
    parser.add_argument(
        "--freeze-epochs",
        type=int,
        default=3,
        help="Epochs to train only the head with the DenseNet backbone frozen "
        "(0 disables staged fine-tuning).",
    )
    parser.add_argument("--head-lr", type=float, default=1e-3)
    parser.add_argument("--fine-tune-lr", type=float, default=1e-4)
    parser.add_argument(
        "--smoke",
        action="store_true",
        help="Tiny sanity run: 2 train / 1 val / 1 test image per class, 1 epoch.",
    )
    parser.add_argument(
        "--no-pretrained",
        action="store_true",
        help="Debug only: build DenseNet-201 without ImageNet weights.",
    )
    # parse_known_args so the same file also runs inside a Jupyter notebook,
    # where sys.argv contains IPython/Kaggle arguments such as "-f".
    args, _ = parser.parse_known_args()
    return args


def find_data_dir(explicit: str | None) -> Path:
    if explicit:
        path = Path(explicit).expanduser().resolve()
        if (path / "Minet 5640 Images").is_dir():
            path = path / "Minet 5640 Images"
        if not path.is_dir():
            raise SystemExit(f"Data directory not found: {path}")
        return path

    candidates: list[Path] = []
    for pattern in ("/kaggle/input/**/Minerals_5640.csv",):
        candidates.extend(Path(p).parent for p in glob.glob(pattern, recursive=True))
    for pattern in ("/kaggle/input/**/Minet 5640 Images",):
        candidates.extend(Path(p) for p in glob.glob(pattern, recursive=True))

    seen: set[str] = set()
    unique: list[Path] = []
    for candidate in candidates:
        key = str(candidate.resolve())
        if key not in seen:
            seen.add(key)
            unique.append(candidate)

    if not unique:
        raise SystemExit(
            "Could not find the Minet v2 dataset under /kaggle/input. "
            "Pass --data-dir explicitly."
        )
    print(f"Using data directory: {unique[0]}")
    return unique[0]


def build_dataframe(data_dir: Path) -> tuple[pd.DataFrame, list[str]]:
    present = sorted(
        p.name
        for p in data_dir.iterdir()
        if p.is_dir() and not p.name.startswith(".")
    )
    if set(EXPECTED_CLASSES).issubset(set(present)):
        classes = EXPECTED_CLASSES
    else:
        classes = present
        print(
            "WARNING: expected class folders were not all found. "
            f"Using: {classes}"
        )
    if len(classes) != 7:
        print(f"WARNING: found {len(classes)} class folders, expected 7.")

    rows: list[tuple[str, int]] = []
    for index, class_name in enumerate(classes):
        class_dir = data_dir / class_name
        if not class_dir.is_dir():
            print(f"WARNING: missing class directory: {class_dir}")
            continue
        for filename in os.listdir(class_dir):
            file_path = class_dir / filename
            if file_path.is_file():
                rows.append((str(file_path), index))

    df = pd.DataFrame(rows, columns=["filepaths", "labels"])
    if df.empty:
        raise SystemExit(f"No images found under {data_dir}")
    return df, classes


def split_dataframe(
    df: pd.DataFrame,
) -> tuple[pd.DataFrame, pd.DataFrame, pd.DataFrame]:
    train_df, dummy_df = train_test_split(
        df,
        train_size=0.6,
        shuffle=True,
        random_state=SEED,
        stratify=df["labels"],
    )
    valid_df, test_df = train_test_split(
        dummy_df,
        train_size=0.5,
        shuffle=True,
        random_state=SEED,
        stratify=dummy_df["labels"],
    )
    return (
        train_df.reset_index(drop=True),
        valid_df.reset_index(drop=True),
        test_df.reset_index(drop=True),
    )


def drop_invalid_images(df: pd.DataFrame, split_name: str) -> pd.DataFrame:
    """Drop images that tf.io.decode_image cannot read (the original found 2)."""
    good: list[str] = []
    bad: list[tuple[str, str]] = []
    total = len(df)
    for index, file_path in enumerate(df["filepaths"].tolist(), start=1):
        try:
            raw = tf.io.read_file(file_path)
            tf.io.decode_image(
                raw, channels=3, expand_animations=False, dtype=tf.uint8
            )
            good.append(file_path)
        except Exception as exc:  # noqa: BLE001 - report any decoder error
            first_line = str(exc).splitlines()[0][:200]
            bad.append((file_path, first_line))
        if index % 1000 == 0:
            print(f"  {split_name}: validated {index}/{total} files", flush=True)

    print(f"{split_name}: {len(good)} valid, {len(bad)} invalid")
    for file_path, error in bad:
        print(f"  dropping invalid image: {file_path} :: {error}")
    return df[df["filepaths"].isin(good)].reset_index(drop=True)


def make_dataset(
    df: pd.DataFrame,
    num_classes: int,
    batch_size: int,
    training: bool,
) -> tf.data.Dataset:
    paths = df["filepaths"].to_numpy()
    labels = df["labels"].to_numpy(dtype=np.int32)
    dataset = tf.data.Dataset.from_tensor_slices((paths, labels))

    if training:
        dataset = dataset.shuffle(
            buffer_size=len(paths), seed=SEED, reshuffle_each_iteration=True
        )

    def decode(path: tf.Tensor, label: tf.Tensor) -> tuple[tf.Tensor, tf.Tensor]:
        raw = tf.io.read_file(path)
        image = tf.io.decode_image(
            raw, channels=3, expand_animations=False, dtype=tf.uint8
        )
        image.set_shape([None, None, 3])
        image = tf.cast(image, tf.float32)  # keep the original 0-255 scale
        image = tf.image.resize(image, IMG_SIZE, method="bilinear")
        return image, tf.one_hot(label, depth=num_classes)

    dataset = dataset.map(decode, num_parallel_calls=tf.data.AUTOTUNE)

    if training:

        def augment(
            image: tf.Tensor, label: tf.Tensor
        ) -> tuple[tf.Tensor, tf.Tensor]:
            image = tf.image.random_flip_left_right(image)
            image = tf.image.random_flip_up_down(image)
            return image, label

        dataset = dataset.map(augment, num_parallel_calls=tf.data.AUTOTUNE)

    return dataset.batch(batch_size).prefetch(tf.data.AUTOTUNE)



def build_model(
    num_classes: int,
    pretrained: bool = True,
    base_trainable: bool = False,
    learning_rate: float = 0.001,
) -> tuple[keras.Model, keras.Model]:
    base_model = keras.applications.DenseNet201(
        include_top=False,
        weights="imagenet" if pretrained else None,
        input_shape=(IMG_SIZE[0], IMG_SIZE[1], 3),
        pooling="max",
    )
    base_model.trainable = base_trainable

    # DenseNet-201's ImageNet weights expect preprocess_input (x/255, then
    # ImageNet mean/std).  Put that preprocessing inside the model so the
    # saved model still accepts raw 0-255 pixels (class_dict.csv scale=1).
    inputs = keras.Input(shape=(IMG_SIZE[0], IMG_SIZE[1], 3), name="image")
    x = keras.layers.Rescaling(1.0 / 255.0, name="rescale")(inputs)
    x = keras.layers.Normalization(
        mean=[0.485, 0.456, 0.406],
        variance=[0.229**2, 0.224**2, 0.225**2],
        name="imagenet_normalize",
    )(x)
    x = base_model(x)
    x = keras.layers.BatchNormalization(
        axis=-1, momentum=0.99, epsilon=0.001
    )(x)
    x = keras.layers.Dense(
        256,
        kernel_regularizer=keras.regularizers.l2(0.016),
        activation="relu",
    )(x)
    x = keras.layers.Dropout(rate=0.45, seed=SEED)(x)
    output = keras.layers.Dense(num_classes, activation="softmax")(x)

    model = keras.Model(inputs=inputs, outputs=output)
    try:
        model.compile(
            optimizer=keras.optimizers.Adamax(learning_rate=learning_rate),
            loss="categorical_crossentropy",
            metrics=["accuracy"],
            jit_compile=False,
        )
    except TypeError:
        model.compile(
            optimizer=keras.optimizers.Adamax(learning_rate=learning_rate),
            loss="categorical_crossentropy",
            metrics=["accuracy"],
        )
    return model, base_model


def evaluate(
    model: keras.Model,
    dataset: tf.data.Dataset,
    classes: list[str],
) -> tuple[float, str, np.ndarray]:
    y_true: list[int] = []
    y_pred: list[int] = []
    for images, labels in dataset:
        probabilities = model(images, training=False)
        y_pred.extend(tf.argmax(probabilities, axis=1).numpy().tolist())
        y_true.extend(tf.argmax(labels, axis=1).numpy().tolist())

    labels_range = list(range(len(classes)))
    accuracy = float(accuracy_score(y_true, y_pred))
    report = classification_report(
        y_true,
        y_pred,
        labels=labels_range,
        target_names=classes,
        digits=4,
        zero_division=0,
    )
    matrix = confusion_matrix(y_true, y_pred, labels=labels_range)
    return accuracy, report, matrix


def save_artifacts(
    model: keras.Model,
    classes: list[str],
    accuracy: float,
    report: str,
    matrix: np.ndarray,
    history: keras.callbacks.History,
    out_dir: Path,
) -> Path:
    out_dir.mkdir(parents=True, exist_ok=True)
    accuracy_text = str(float(accuracy))
    accuracy_short = accuracy_text[: accuracy_text.rfind(".") + 3]
    stem = f"DenseNet_201-minerals-{accuracy_short}"

    saved_model = out_dir / f"{stem}.h5"
    try:
        model.save(str(saved_model))
        print(f"Model saved to {saved_model}", flush=True)
    except Exception as exc:  # noqa: BLE001 - fall back to .keras
        print(f"Could not save .h5 ({exc!r}); falling back to .keras", flush=True)
        saved_model = out_dir / f"{stem}.keras"
        model.save(str(saved_model))
        print(f"Model saved to {saved_model}", flush=True)

    class_df = pd.DataFrame(
        {
            "class_index": list(range(len(classes))),
            "class": classes,
            "height": [IMG_SIZE[0]] * len(classes),
            "width": [IMG_SIZE[1]] * len(classes),
            "scale by": [1] * len(classes),
            "Offset": [0] * len(classes),
        }
    )
    class_df.to_csv(out_dir / "class_dict.csv", index=False)

    with open(out_dir / "classification_report.txt", "w", encoding="utf-8") as fh:
        fh.write(report)
    pd.DataFrame(matrix).to_csv(out_dir / "confusion_matrix.csv", index=False)
    history_df = pd.DataFrame(
        {key: pd.Series(values) for key, values in history.history.items()}
    )
    history_df.insert(0, "epoch", range(1, len(history_df) + 1))
    history_df.to_csv(out_dir / "history.csv", index=False)
    history_df.to_csv(out_dir / "training_log.csv", index=False)

    metrics = {
        "model": "DenseNet201",
        "dataset": "Minet v2 (5,640 images, 7 classes)",
        "test_accuracy": accuracy,
        "test_errors": int(matrix.sum() - np.trace(matrix)),
        "test_samples": int(matrix.sum()),
        "classes": classes,
        "class_indices": {name: i for i, name in enumerate(classes)},
        "saved_model": saved_model.name,
        "img_size": list(IMG_SIZE),
        "scale_by": 1,
        "offset": 0,
    }
    with open(out_dir / "metrics.json", "w", encoding="utf-8") as fh:
        json.dump(metrics, fh, indent=2)
    print(f"class_dict.csv saved to {out_dir / 'class_dict.csv'}", flush=True)
    return saved_model


def main() -> None:
    args = parse_args()

    try:
        keras.utils.set_random_seed(SEED)
    except AttributeError:
        tf.random.set_seed(SEED)
        np.random.seed(SEED)

    gpus = tf.config.list_physical_devices("GPU")
    print(
        f"TensorFlow {tf.__version__} | Keras {keras.__version__} | "
        f"GPUs: {gpus}",
        flush=True,
    )
    if not gpus:
        print(
            "WARNING: no GPU detected. Training DenseNet-201 on CPU is slow.",
            flush=True,
        )

    data_dir = find_data_dir(args.data_dir)
    df, classes = build_dataframe(data_dir)
    print(f"Classes ({len(classes)}): {classes}", flush=True)
    print(f"Total images: {len(df)}", flush=True)

    train_df, valid_df, test_df = split_dataframe(df)
    print(
        f"Split before validation: train={len(train_df)} "
        f"valid={len(valid_df)} test={len(test_df)}",
        flush=True,
    )

    train_df = drop_invalid_images(train_df, "train")
    valid_df = drop_invalid_images(valid_df, "valid")
    test_df = drop_invalid_images(test_df, "test")
    print(
        f"Split after validation: train={len(train_df)} "
        f"valid={len(valid_df)} test={len(test_df)}",
        flush=True,
    )

    if args.smoke:
        train_df = train_df.groupby("labels").head(2).reset_index(drop=True)
        valid_df = valid_df.groupby("labels").head(1).reset_index(drop=True)
        test_df = test_df.groupby("labels").head(1).reset_index(drop=True)
        args.epochs = 1
        print(
            f"SMOKE mode: train={len(train_df)} valid={len(valid_df)} "
            f"test={len(test_df)} epochs={args.epochs}",
            flush=True,
        )

    train_ds = make_dataset(train_df, len(classes), args.batch_size, training=True)
    valid_ds = make_dataset(valid_df, len(classes), args.batch_size, training=False)
    test_ds = make_dataset(test_df, len(classes), args.batch_size, training=False)

    out_dir = (
        Path(args.out_dir)
        if args.out_dir
        else Path("/kaggle/working")
        if os.path.isdir("/kaggle/working")
        else Path("minet_v2_output")
    )
    out_dir.mkdir(parents=True, exist_ok=True)

    freeze_epochs = min(max(args.freeze_epochs, 0), args.epochs)
    model, base_model = build_model(
        len(classes),
        pretrained=not args.no_pretrained,
        base_trainable=(freeze_epochs == 0),
        learning_rate=(args.head_lr if freeze_epochs > 0 else args.fine_tune_lr),
    )
    model.summary(print_fn=lambda line: print(line, flush=True))

    histories: list[keras.callbacks.History] = []
    if freeze_epochs > 0:
        print(
            f"Stage 1/2: frozen DenseNet backbone, {freeze_epochs} epochs at "
            f"lr={args.head_lr}",
            flush=True,
        )
        histories.append(
            model.fit(
                train_ds,
                validation_data=valid_ds,
                epochs=freeze_epochs,
                verbose=2,
                callbacks=[],
            )
        )

    remaining_epochs = args.epochs - freeze_epochs
    if remaining_epochs > 0:
        if freeze_epochs > 0:
            base_model.trainable = True
            try:
                model.compile(
                    optimizer=keras.optimizers.Adamax(
                        learning_rate=args.fine_tune_lr
                    ),
                    loss="categorical_crossentropy",
                    metrics=["accuracy"],
                    jit_compile=False,
                )
            except TypeError:
                model.compile(
                    optimizer=keras.optimizers.Adamax(
                        learning_rate=args.fine_tune_lr
                    ),
                    loss="categorical_crossentropy",
                    metrics=["accuracy"],
                )
            print(
                f"Stage 2/2: unfroze backbone, {remaining_epochs} epochs at "
                f"lr={args.fine_tune_lr}",
                flush=True,
            )
        histories.append(
            model.fit(
                train_ds,
                validation_data=valid_ds,
                initial_epoch=freeze_epochs,
                epochs=args.epochs,
                verbose=2,
                callbacks=[
                    keras.callbacks.ReduceLROnPlateau(
                        monitor="val_accuracy",
                        mode="max",
                        factor=0.5,
                        patience=2,
                        min_lr=1e-6,
                        verbose=1,
                    ),
                    keras.callbacks.EarlyStopping(
                        monitor="val_accuracy",
                        mode="max",
                        patience=8,
                        restore_best_weights=True,
                        verbose=1,
                    ),
                ],
            )
        )

    history = keras.callbacks.History()
    combined: dict[str, list[float]] = {}
    total_epochs = 0
    for item in histories:
        if not item.history:
            continue
        item_epochs = len(next(iter(item.history.values())))
        for key, values in item.history.items():
            if key not in combined:
                combined[key] = [float("nan")] * total_epochs
            combined[key].extend(values)
        for key in combined:
            if key not in item.history:
                combined[key].extend([float("nan")] * item_epochs)
        total_epochs += item_epochs
    history.history = combined

    accuracy, report, matrix = evaluate(model, test_ds, classes)
    print(f"Test accuracy: {accuracy * 100:.2f}%", flush=True)
    print(report, flush=True)

    saved_model = save_artifacts(
        model=model,
        classes=classes,
        accuracy=accuracy,
        report=report,
        matrix=matrix,
        history=history,
        out_dir=out_dir,
    )
    print(f"Done. Model: {saved_model}", flush=True)


if __name__ == "__main__":
    main()