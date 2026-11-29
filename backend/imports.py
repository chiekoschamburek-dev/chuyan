import csv
import logging
from datetime import datetime
from io import BytesIO, StringIO
from uuid import uuid4

from fastapi import UploadFile
from PIL import Image, ImageOps

from .inference import Predictor
from .storage import ImportedImage, utc_iso

MAX_ITEMS = 20
MAX_CSV_BYTES = 128 * 1024
MAX_IMAGE_BYTES = 10 * 1024 * 1024
# Reserve 1 MiB for the CSV and multipart overhead in a full batch.
MAX_IMPORT_BYTES = MAX_ITEMS * MAX_IMAGE_BYTES + 1024 * 1024
MAX_PIXELS = 16_000_000
_REQUIRED_COLUMNS = {"filename", "declarant", "plate_number", "captured_at"}
_IMAGE_FORMATS = ("JPEG", "PNG", "WEBP", "BMP")
logger = logging.getLogger(__name__)


class InvalidImport(ValueError):
    pass


def parse_manifest(file: UploadFile) -> dict[str, dict[str, str]]:
    data = file.file.read(MAX_CSV_BYTES + 1)
    if len(data) > MAX_CSV_BYTES:
        raise InvalidImport("The CSV exceeds 128 KiB")
    try:
        reader = csv.DictReader(StringIO(data.decode("utf-8-sig"), newline=""), strict=True)
        headers = reader.fieldnames or []
        if not _REQUIRED_COLUMNS.issubset(headers) or len(set(headers)) != len(headers):
            raise InvalidImport("The CSV must contain filename, declarant, plate_number and captured_at")
        rows = {}
        for row in reader:
            if None in row:
                raise InvalidImport(f"CSV line {reader.line_num} has more fields than the header")
            filename = (row["filename"] or "").strip()
            if not filename or "/" in filename or "\\" in filename or filename in {".", ".."}:
                raise InvalidImport("CSV filenames must be plain filenames")
            if filename in rows:
                raise InvalidImport(f"Duplicate CSV filename: {filename}")
            if len(rows) == MAX_ITEMS:
                raise InvalidImport(f"An import can contain up to {MAX_ITEMS} CSV rows")
            rows[filename] = {column: row[column] or "" for column in _REQUIRED_COLUMNS}
        return rows
    except (csv.Error, UnicodeDecodeError) as exc:
        raise InvalidImport("The manifest must be a valid UTF-8 CSV") from exc


def import_images(manifest: UploadFile, files: list[UploadFile], predictor: Predictor) -> list[ImportedImage]:
    if len(files) > MAX_ITEMS:
        raise InvalidImport(f"An import can contain up to {MAX_ITEMS} image files")
    metadata = parse_manifest(manifest)
    uploads = {}
    for upload in files:
        filename = (upload.filename or "").strip()
        if not filename or "/" in filename or "\\" in filename or filename in {".", ".."}:
            raise InvalidImport("Uploaded images must have plain filenames")
        if filename in uploads:
            raise InvalidImport(f"Duplicate uploaded filename: {filename}")
        uploads[filename] = upload

    if not metadata and not uploads:
        raise InvalidImport("An import must contain at least one CSV row or image file")

    return [
        process_image(filename, metadata.get(filename), uploads.get(filename), predictor)
        for filename in dict.fromkeys((*metadata, *uploads))
    ]


def process_image(
    filename: str,
    row: dict[str, str] | None,
    upload: UploadFile | None,
    predictor: Predictor,
) -> ImportedImage:
    item = ImportedImage(id=str(uuid4()), filename=filename)
    if row is None:
        item.error_code = "missing_metadata"
        return item

    item.declarant = (row["declarant"] or "").strip() or None
    item.plate_number = (row["plate_number"] or "").strip().upper() or None
    try:
        captured_at = datetime.fromisoformat((row["captured_at"] or "").strip())
        utc_iso(captured_at)
        item.captured_at = captured_at
    except (ValueError, OverflowError):
        pass

    if item.declarant is None or item.plate_number is None or item.captured_at is None:
        item.error_code = "invalid_metadata"
        return item
    if upload is None:
        item.error_code = "missing_image"
        return item

    data = upload.file.read(MAX_IMAGE_BYTES + 1)
    if len(data) > MAX_IMAGE_BYTES:
        item.error_code = "image_too_large"
        return item
    try:
        with Image.open(BytesIO(data), formats=_IMAGE_FORMATS) as original:
            if original.width * original.height > MAX_PIXELS:
                item.error_code = "image_too_large"
                return item
            if getattr(original, "is_animated", False):
                item.error_code = "invalid_image"
                return item
            with ImageOps.exif_transpose(original) as oriented:
                with oriented.convert("RGB") as rgb, BytesIO() as encoded:
                    rgb.thumbnail((2048, 2048), Image.Resampling.LANCZOS)
                    rgb.save(encoded, format="JPEG", quality=90)
                    item.image = encoded.getvalue()
    except Image.DecompressionBombError:
        item.error_code = "image_too_large"
        return item
    except (OSError, SyntaxError, ValueError):
        item.error_code = "invalid_image"
        return item

    try:
        item.prediction = predictor(item.image)
    except Exception:
        logger.exception("Model inference failed for record %s", item.id)
        item.error_code = "inference_failed"
        return item

    item.status = "recognized" if item.prediction is not None else "pending_model"
    return item
