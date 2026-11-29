from io import BytesIO
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase

from fastapi.testclient import TestClient
from PIL import Image

from backend.inference import Prediction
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
        temporary = TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.data_dir = Path(temporary.name)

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
