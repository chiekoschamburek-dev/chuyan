import sqlite3
from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path

from .inference import Prediction
from .schemas import Record, RecordError, RecordStatus

_RECORD_COLUMNS = """
    id, import_id, filename, declarant, plate_number, captured_at, status,
    error_code, mineral, score, model_version, image IS NOT NULL AS has_image
"""


@dataclass
class ImportedImage:
    id: str
    filename: str
    status: RecordStatus = "failed"
    error_code: RecordError | None = None
    declarant: str | None = None
    plate_number: str | None = None
    captured_at: datetime | None = None
    prediction: Prediction | None = None
    image: bytes | None = None


def utc_iso(value: datetime) -> str:
    if value.tzinfo is None or value.utcoffset() is None:
        raise ValueError("A timezone offset is required")
    return value.astimezone(UTC).isoformat(timespec="microseconds")


def as_record(row: sqlite3.Row) -> Record:
    return Record(
        id=row["id"],
        import_id=row["import_id"],
        filename=row["filename"],
        declarant=row["declarant"],
        plate_number=row["plate_number"],
        captured_at=row["captured_at"],
        status=row["status"],
        error_code=row["error_code"],
        prediction=(
            Prediction(
                mineral=row["mineral"],
                score=row["score"],
                model_version=row["model_version"],
            )
            if row["model_version"] is not None
            else None
        ),
        image_url=f"/records/{row['id']}/image" if row["has_image"] else None,
    )


class Store:
    def __init__(self, path: Path):
        self.path = path

    @contextmanager
    def connect(self) -> Iterator[sqlite3.Connection]:
        connection = sqlite3.connect(self.path, timeout=15)
        connection.row_factory = sqlite3.Row
        try:
            connection.execute("PRAGMA foreign_keys = ON")
            with connection:
                yield connection
        finally:
            connection.close()

    def initialize(self) -> None:
        self.path.parent.mkdir(parents=True, exist_ok=True)
        with self.connect() as connection:
            connection.execute("PRAGMA journal_mode = WAL")
            connection.executescript("""
                CREATE TABLE IF NOT EXISTS imports (
                    id TEXT PRIMARY KEY,
                    created_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS records (
                    id TEXT PRIMARY KEY,
                    import_id TEXT NOT NULL REFERENCES imports(id),
                    position INTEGER NOT NULL,
                    filename TEXT NOT NULL,
                    declarant TEXT,
                    plate_number TEXT,
                    captured_at TEXT,
                    status TEXT NOT NULL CHECK (status IN ('pending_model', 'recognized', 'failed')),
                    error_code TEXT,
                    mineral TEXT,
                    score REAL,
                    model_version TEXT,
                    image BLOB
                );
                CREATE INDEX IF NOT EXISTS records_import_position ON records(import_id, position);
                CREATE INDEX IF NOT EXISTS records_capture_time ON records(captured_at);
                CREATE INDEX IF NOT EXISTS records_plate_time ON records(plate_number, captured_at);
            """)

    def add_import(self, import_id: str, created_at: str, items: list[ImportedImage]) -> None:
        with self.connect() as connection:
            connection.execute(
                "INSERT INTO imports (id, created_at) VALUES (?, ?)", (import_id, created_at)
            )
            for position, item in enumerate(items):
                prediction = item.prediction
                connection.execute(
                    """
                    INSERT INTO records (
                        id, import_id, position, filename, declarant, plate_number,
                        captured_at, status, error_code, mineral, score, model_version, image
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        item.id, import_id, position, item.filename, item.declarant,
                        item.plate_number, utc_iso(item.captured_at) if item.captured_at else None,
                        item.status, item.error_code,
                        prediction.mineral if prediction else None,
                        prediction.score if prediction else None,
                        prediction.model_version if prediction else None, item.image,
                    ),
                )

    def get_import(self, import_id: str) -> tuple[str, list[Record]] | None:
        with self.connect() as connection:
            batch = connection.execute(
                "SELECT created_at FROM imports WHERE id = ?", (import_id,)
            ).fetchone()
            if batch is None:
                return None
            records = connection.execute(
                f"SELECT {_RECORD_COLUMNS} FROM records WHERE import_id = ? ORDER BY position",
                (import_id,),
            )
            return batch["created_at"], [as_record(row) for row in records]

    def list_records(
        self,
        *,
        plate_number: str | None,
        captured_from: str | None,
        captured_to: str | None,
        status: RecordStatus | None,
        limit: int,
        offset: int,
    ) -> tuple[list[Record], int]:
        conditions = []
        parameters = []
        for value, condition in (
            (plate_number, "plate_number = ?"),
            (captured_from, "captured_at >= ?"),
            (captured_to, "captured_at <= ?"),
            (status, "status = ?"),
        ):
            if value is not None:
                conditions.append(condition)
                parameters.append(value)
        where = "WHERE " + " AND ".join(conditions) if conditions else ""
        with self.connect() as connection:
            connection.execute("BEGIN")
            total = connection.execute(
                f"SELECT COUNT(*) FROM records {where}", parameters
            ).fetchone()[0]
            records = connection.execute(
                f"""
                SELECT {_RECORD_COLUMNS} FROM records {where}
                ORDER BY captured_at DESC, id DESC LIMIT ? OFFSET ?
                """,
                (*parameters, limit, offset),
            )
            return [as_record(row) for row in records], total

    def get_image(self, record_id: str) -> bytes | None:
        with self.connect() as connection:
            row = connection.execute(
                "SELECT image FROM records WHERE id = ?", (record_id,)
            ).fetchone()
            return row["image"] if row else None
