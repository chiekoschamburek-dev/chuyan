import os
from contextlib import asynccontextmanager
from datetime import UTC, datetime
from pathlib import Path
from typing import Annotated
from uuid import UUID, uuid4

from fastapi import FastAPI, File, HTTPException, Query, Response, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from starlette.middleware.body_limit import RequestBodyLimitMiddleware

from .imports import MAX_IMPORT_BYTES, InvalidImport, import_images
from .inference import Predictor, load_configured_predictor
from .schemas import ImportResult, RecordPage, RecordStatus
from .storage import Store, utc_iso

MAX_SQLITE_INTEGER = 2**63 - 1


def create_app(data_dir: Path | None = None, predictor: Predictor | None = None) -> FastAPI:
    default_dir = Path(__file__).resolve().parent / "data"
    store = Store((data_dir or Path(os.getenv("CHUYAN_DATA_DIR", str(default_dir)))) / "records.sqlite3")

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        app.state.predictor = predictor if predictor is not None else load_configured_predictor()
        store.initialize()
        yield

    app = FastAPI(title="雏燕矿种识别后端", version="0.1.0", lifespan=lifespan)
    app.add_middleware(RequestBodyLimitMiddleware, max_body_size=MAX_IMPORT_BYTES)
    origins = [
        origin.strip()
        for origin in os.getenv("CHUYAN_CORS_ORIGINS", "").split(",")
        if origin.strip()
    ]
    if origins:
        app.add_middleware(
            CORSMiddleware,
            allow_origins=origins,
            allow_methods=["GET", "POST"],
            allow_headers=["Content-Type"],
        )

    @app.get("/health")
    def health() -> dict[str, str]:
        return {"status": "ok"}

    def read_import(import_id: str) -> ImportResult:
        result = store.get_import(import_id)
        if result is None:
            raise HTTPException(status_code=404, detail="Import not found")
        created_at, items = result
        return ImportResult(id=import_id, created_at=created_at, items=items)

    @app.post(
        "/imports",
        status_code=201,
        responses={413: {"description": "Request body exceeds the upload size limit"}},
    )
    def add_import(
        manifest: Annotated[UploadFile, File(description="UTF-8 CSV manifest")],
        files: Annotated[list[UploadFile] | None, File(description="Image files")] = None,
    ) -> ImportResult:
        try:
            items = import_images(manifest, files or [], app.state.predictor)
        except InvalidImport as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc

        import_id = str(uuid4())
        store.add_import(import_id, utc_iso(datetime.now(UTC)), items)
        return read_import(import_id)

    @app.get("/imports/{import_id}")
    def get_import(import_id: UUID) -> ImportResult:
        return read_import(str(import_id))

    @app.get("/records")
    def list_records(
        plate_number: Annotated[str | None, Query(min_length=1)] = None,
        captured_from: datetime | None = None,
        captured_to: datetime | None = None,
        status: RecordStatus | None = None,
        limit: Annotated[int, Query(ge=1, le=100)] = 50,
        offset: Annotated[int, Query(ge=0, le=MAX_SQLITE_INTEGER)] = 0,
    ) -> RecordPage:
        try:
            start = utc_iso(captured_from) if captured_from else None
            end = utc_iso(captured_to) if captured_to else None
        except (ValueError, OverflowError) as exc:
            raise HTTPException(status_code=422, detail="Capture time must have a valid timezone") from exc
        if start and end and start > end:
            raise HTTPException(status_code=422, detail="captured_from must be at or before captured_to")

        items, total = store.list_records(
            plate_number=plate_number.strip().upper() if plate_number else None,
            captured_from=start,
            captured_to=end,
            status=status,
            limit=limit,
            offset=offset,
        )
        return RecordPage(items=items, total=total, limit=limit, offset=offset)

    @app.get(
        "/records/{record_id}/image",
        response_class=Response,
        responses={200: {"content": {"image/jpeg": {}}}},
    )
    def get_image(record_id: UUID) -> Response:
        data = store.get_image(str(record_id))
        if data is None:
            raise HTTPException(status_code=404, detail="Image not found")
        return Response(content=data, media_type="image/jpeg")

    return app


app = create_app()
