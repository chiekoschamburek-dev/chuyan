from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel

from .inference import Prediction

RecordStatus = Literal["pending_model", "recognized", "failed"]
RecordError = Literal[
    "missing_image",
    "missing_metadata",
    "invalid_metadata",
    "invalid_image",
    "image_too_large",
    "inference_failed",
]


class Record(BaseModel):
    id: UUID
    import_id: UUID
    filename: str
    declarant: str | None
    plate_number: str | None
    captured_at: datetime | None
    status: RecordStatus
    error_code: RecordError | None
    prediction: Prediction | None
    image_url: str | None


class ImportResult(BaseModel):
    id: UUID
    created_at: datetime
    items: list[Record]


class RecordPage(BaseModel):
    items: list[Record]
    total: int
    limit: int
    offset: int
