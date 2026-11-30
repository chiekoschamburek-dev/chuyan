from hashlib import sha256
from io import BytesIO
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase
from unittest.mock import patch

from backend.download_model import CLASS_DICT_FILENAME, MODEL_FILENAME, download_model, verify_model_files


class ModelDownloadTest(TestCase):
    def test_download_uses_pinned_revision_and_reuses_verified_files(self):
        files = {MODEL_FILENAME: b"weights", CLASS_DICT_FILENAME: b"labels"}
        hashes = {name: sha256(content).hexdigest() for name, content in files.items()}
        with TemporaryDirectory() as temp:
            directory = Path(temp)
            with patch("backend.download_model.MODEL_FILES", hashes):
                with patch("backend.download_model.urlopen", side_effect=map(BytesIO, files.values())) as open_url:
                    download_model(directory)
                    download_model(directory)
                paths = verify_model_files(directory)
            self.assertEqual([path.read_bytes() for path in paths], list(files.values()))
            self.assertEqual(open_url.call_count, 2)
            for call in open_url.call_args_list:
                self.assertRegex(call.args[0], r"/resolve/[a-f0-9]{40}/")

    def test_download_discards_a_file_with_the_wrong_checksum(self):
        with TemporaryDirectory() as temp:
            directory = Path(temp)
            with patch("backend.download_model.urlopen", return_value=BytesIO(b"incorrect file")):
                with self.assertRaisesRegex(ValueError, "SHA-256 mismatch"):
                    download_model(directory)
            self.assertEqual(list(directory.iterdir()), [])

    def test_missing_release_file_prevents_loading(self):
        with TemporaryDirectory() as temp:
            with self.assertRaisesRegex(ValueError, "python -m backend.download_model"):
                verify_model_files(Path(temp))
