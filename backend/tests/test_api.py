from asyncio import run
from io import BytesIO
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase
from unittest.mock import Mock, patch

from fastapi.testclient import TestClient
from httpx import ASGITransport, AsyncClient
from PIL import Image

from backend.inference import Prediction, read_class_map
from backend.main import create_app

MANIFEST = (
    "filename,declarant,plate_number,captured_at\n"
    "sample.png,示例申报人,京a12345,2026-11-29T10:00:00+08:00\n"
)


def sample_image() -> bytes:
    with Image.new("RGB", (8, 10), "gray") as image, BytesIO() as buffer:
        image.save(buffer, format="PNG")
        return buffer.getvalue()


def upload(client: TestClient, manifest: str = MANIFEST, *other_files):
    return client.post(
        "/imports",
        files=[
            ("manifest", ("manifest.csv", manifest.encode("utf-8-sig"), "text/csv")),
            ("files", ("sample.png", sample_image(), "image/png")),
            *other_files,
        ],
    )


class ImportApiTest(TestCase):
    def setUp(self):
        self.enterContext(patch.dict("os.environ", {"CHUYAN_MODEL_PATH": ""}))
        temporary = TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.data_dir = Path(temporary.name)
        self.enterContext(patch("backend.inference.DEFAULT_MODEL_DIR", self.data_dir / "models"))

    def test_mixed_import_is_persisted_without_a_model(self):
        manifest = MANIFEST + (
            "bad.png,示例申报人,京B12345,2026-11-29T11:00:00+08:00\n"
            "missing.png,示例申报人,京C12345,2026-11-29T12:00:00+08:00\n"
        )
        with TestClient(create_app(self.data_dir)) as client:
            result = upload(client, manifest, ("files", ("bad.png", b"not a PNG", "image/png")))
            self.assertEqual(result.status_code, 201, result.text)
            batch = result.json()
            first, bad, missing = batch["items"]
            self.assertEqual(first["status"], "pending_model")
            self.assertIsNone(first["prediction"])
            self.assertEqual(bad["error_code"], "invalid_image")
            self.assertEqual(missing["error_code"], "missing_image")

        with TestClient(create_app(self.data_dir)) as client:
            self.assertEqual(client.get(f"/imports/{batch['id']}").json(), batch)
            history = client.get(
                "/records",
                params={
                    "plate_number": "京a12345",
                    "captured_from": "2026-11-29T02:00:00Z",
                    "captured_to": "2026-11-29T02:00:00Z",
                },
            )
            self.assertEqual(history.json()["items"], [first])
            self.assertEqual(history.json()["total"], 1)
            response = client.get(first["image_url"])
            self.assertEqual(response.headers["content-type"], "image/jpeg")
            with Image.open(BytesIO(response.content)) as image:
                self.assertEqual(image.format, "JPEG")
                self.assertEqual(image.mode, "RGB")

    def test_large_png_and_jpeg_are_normalized_before_inference(self):
        with Image.new("L", (4096, 4096), 128) as png, BytesIO() as buffer:
            png.save(buffer, format="PNG", compress_level=0)
            png_bytes = buffer.getvalue()
        with Image.new("RGB", (6000, 3000), "gray") as jpeg, BytesIO() as buffer:
            exif = jpeg.getexif()
            exif[274] = 6
            jpeg.save(buffer, format="JPEG", exif=exif)
            jpeg_bytes = buffer.getvalue()
        self.assertGreater(len(png_bytes), 10 * 1024 * 1024)

        sizes = []

        def predictor(image_bytes: bytes) -> Prediction:
            with Image.open(BytesIO(image_bytes)) as image:
                self.assertEqual(image.format, "JPEG")
                self.assertEqual(image.mode, "RGB")
                sizes.append(image.size)
            return Prediction(mineral="quartz", score=0.8, model_version="test")

        manifest = MANIFEST.splitlines()[0] + "\n" + (
            "large.png,Test,TEST-01,2026-11-30T02:00:00Z\n"
            "large.jpg,Test,TEST-02,2026-11-30T02:00:00Z\n"
        )
        with TestClient(create_app(self.data_dir, predictor)) as client:
            result = client.post("/imports", files=[
                ("manifest", ("manifest.csv", manifest, "text/csv")),
                ("files", ("large.png", png_bytes, "image/png")),
                ("files", ("large.jpg", jpeg_bytes, "image/jpeg")),
            ])
            self.assertEqual(result.status_code, 201, result.text)
            self.assertEqual([record["status"] for record in result.json()["items"]],
                             ["recognized", "recognized"])
        self.assertEqual(sizes, [(2048, 2048), (1024, 2048)])

    def test_images_over_the_hard_limits_do_not_reach_inference(self):
        predictor = Mock()
        with TestClient(create_app(self.data_dir, predictor)) as client:
            for limit in ("MAX_IMAGE_BYTES", "MAX_PIXELS"):
                with self.subTest(limit=limit), patch(f"backend.imports.{limit}", 1):
                    response = upload(client)
                    self.assertEqual(response.status_code, 201, response.text)
                    item = response.json()["items"][0]
                    self.assertEqual(item["error_code"], "image_too_large")
                    self.assertIsNone(item["image_url"])
        predictor.assert_not_called()
    def test_duplicate_csv_filename_rejects_batch_without_writing(self):
        with TestClient(create_app(self.data_dir)) as client:
            result = upload(client, MANIFEST + MANIFEST.split("\n", 1)[1])
            self.assertEqual(result.status_code, 422)
            self.assertEqual(client.get("/records").json()["total"], 0)

    def test_model_adapter_can_supply_a_prediction(self):
        def predictor(normalized_image: bytes) -> Prediction:
            with Image.open(BytesIO(normalized_image)) as image:
                self.assertEqual(image.format, "JPEG")
            return Prediction(mineral="测试矿种", score=0.8, model_version="test")

        with TestClient(create_app(self.data_dir, predictor)) as client:
            result = upload(client)
            self.assertEqual(result.status_code, 201, result.text)
            item = result.json()["items"][0]
            self.assertEqual(item["status"], "recognized")
            self.assertEqual(
                item["prediction"],
                {"mineral": "测试矿种", "score": 0.8, "model_version": "test"},
            )

    def test_frontend_contract_and_query_validation(self):
        with TestClient(create_app(self.data_dir)) as client:
            self.assertEqual(client.get("/health").json(), {"status": "ok"})
            self.assertEqual(client.get("/openapi.json").status_code, 200)
            naive = client.get("/records", params={"captured_from": "2026-11-29T10:00:00"})
            self.assertEqual(naive.status_code, 422)

    def test_manifest_only_returns_and_persists_missing_images(self):
        manifest = MANIFEST + "other.png,示例申报人,京B12345,2026-11-29T11:00:00+08:00\n"
        with TestClient(create_app(self.data_dir)) as client:
            result = client.post(
                "/imports",
                files={"manifest": ("manifest.csv", manifest.encode("utf-8"), "text/csv")},
            )
            self.assertEqual(result.status_code, 201, result.text)
            batch = result.json()
            self.assertEqual(
                [(item["filename"], item["status"], item["error_code"]) for item in batch["items"]],
                [("sample.png", "failed", "missing_image"), ("other.png", "failed", "missing_image")],
            )
            self.assertEqual(client.get(f"/imports/{batch['id']}").json(), batch)
            self.assertEqual(client.get("/records").json()["total"], 2)

    def test_empty_manifest_without_images_does_not_create_batch(self):
        manifest = MANIFEST.splitlines()[0]
        with TestClient(create_app(self.data_dir)) as client:
            result = client.post(
                "/imports", files={"manifest": ("manifest.csv", manifest, "text/csv")}
            )
            self.assertEqual(result.status_code, 422)
            self.assertEqual(result.json()["detail"], "An import must contain at least one CSV row or image file")
            self.assertEqual(client.get("/records").json()["total"], 0)

    def test_csv_row_with_more_values_than_columns_rejects_entire_batch(self):
        manifest = MANIFEST + "extra.png,示例申报人,京B12345,2026-11-29T11:00:00+08:00,extra\n"
        with TestClient(create_app(self.data_dir)) as client:
            result = upload(client, manifest)
            self.assertEqual(result.status_code, 422)
            self.assertIn("line 3", result.json()["detail"])
            self.assertEqual(client.get("/records").json()["total"], 0)

    def test_pagination_offset_fits_in_sqlite_integer(self):
        with TestClient(create_app(self.data_dir), raise_server_exceptions=False) as client:
            uploaded = upload(client)
            self.assertEqual(uploaded.status_code, 201, uploaded.text)
            boundary = 2**63 - 1
            valid = client.get("/records", params={"offset": boundary})
            self.assertEqual(valid.status_code, 200, valid.text)
            self.assertEqual(valid.json()["items"], [])
            self.assertEqual(valid.json()["total"], 1)
            invalid = client.get("/records", params={"offset": boundary + 1})
            self.assertEqual(invalid.status_code, 422, invalid.text)

    def test_oversized_content_length_is_rejected_without_reading_body(self):
        async def send_upload():
            with patch("backend.main.MAX_IMPORT_BYTES", 1024):
                app = create_app(self.data_dir)
            async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
                chunks_read = []

                async def upload_body():
                    chunks_read.append(True)
                    yield b"x" * 1025

                response = await client.post(
                    "/imports",
                    headers={
                        "Content-Type": "multipart/form-data; boundary=upload",
                        "Content-Length": "1025",
                    },
                    content=upload_body(),
                )
                self.assertEqual(response.status_code, 413, response.text)
                self.assertEqual(chunks_read, [])

        run(send_upload())

    def test_oversized_stream_stops_reading_after_crossing_limit(self):
        async def send_upload(declared_length: str | None):
            with patch("backend.main.MAX_IMPORT_BYTES", 1024):
                app = create_app(self.data_dir)
            async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
                chunks_read = []
                chunks = (
                    b'--upload\r\nContent-Disposition: form-data; name="manifest"; '
                    b'filename="manifest.csv"\r\n\r\n' + b"x" * 800,
                    b"x" * 256,
                    b"\r\n--upload--\r\n",
                )

                async def upload_body():
                    for chunk in chunks:
                        chunks_read.append(len(chunk))
                        yield chunk

                headers = {"Content-Type": "multipart/form-data; boundary=upload"}
                if declared_length is not None:
                    headers["Content-Length"] = declared_length
                response = await client.post("/imports", headers=headers, content=upload_body())
                self.assertEqual(response.status_code, 413, response.text)
                self.assertEqual(chunks_read, [len(chunk) for chunk in chunks[:2]])

        for declared_length in (None, "100"):
            with self.subTest(declared_length=declared_length):
                run(send_upload(declared_length))

    def test_configured_model_is_loaded_once_on_startup(self):
        prediction = Prediction(mineral="quartz", score=0.95, model_version="test")
        with patch("backend.main.load_configured_predictor", return_value=lambda _: prediction) as load:
            with TestClient(create_app(self.data_dir)) as client:
                first = upload(client)
                second = upload(client)
                self.assertEqual(first.status_code, 201, first.text)
                self.assertEqual(second.status_code, 201, second.text)
                self.assertEqual(first.json()["items"][0]["prediction"], prediction.model_dump())
                self.assertEqual(client.get("/records", params={"status": "recognized"}).json()["total"], 2)
            load.assert_called_once()

    def test_bad_model_path_fails_at_startup(self):
        missing_model = self.data_dir / "missing.h5"
        with patch.dict("os.environ", {"CHUYAN_MODEL_PATH": str(missing_model)}):
            with self.assertRaisesRegex(FileNotFoundError, "model not found"):
                with TestClient(create_app(self.data_dir)):
                    self.fail("Startup accepted a missing model")


class ClassMapTest(TestCase):
    def test_class_labels_follow_model_indices(self):
        with TemporaryDirectory() as directory:
            path = Path(directory) / "class_dict.csv"
            path.write_text(
                "class_index,class,height,width,scale by,Offset\n"
                "1,quartz,224,224,1,0\n"
                "0,biotite,224,224,1,0\n",
                encoding="utf-8-sig",
            )
            class_map = read_class_map(path)
            self.assertEqual(class_map.labels, ("biotite", "quartz"))
            self.assertEqual(class_map.size, (224, 224))

    def test_class_map_rejects_non_contiguous_indices(self):
        with TemporaryDirectory() as directory:
            path = Path(directory) / "class_dict.csv"
            path.write_text(
                "class_index,class,height,width,scale by,Offset\n"
                "0,biotite,224,224,1,0\n"
                "2,quartz,224,224,1,0\n",
                encoding="utf-8",
            )
            with self.assertRaisesRegex(ValueError, "indices 0 through N-1"):
                read_class_map(path)
