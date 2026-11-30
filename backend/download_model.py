from hashlib import file_digest
from pathlib import Path
from shutil import copyfileobj
from tempfile import NamedTemporaryFile
from urllib.request import urlopen

MODEL_REPO = "pxyyyppp/chuyan-densenet201-minet-v2"
MODEL_REVISION = "9543b7f57a24756211d40355c63f05eca4b8ad3b"
MODEL_FILENAME = "DenseNet_201-minerals-0.93-inference.h5"
CLASS_DICT_FILENAME = "class_dict.csv"
MODEL_FILES = {
    MODEL_FILENAME: "40a1f23dd231e7bfb575b7f626e325c320eab8cca24f81d90c36cc1a86083da8",
    CLASS_DICT_FILENAME: "d3f45702e36798d5567be12668b999062a18023450dff7d332877370f68e11e8",
}
DEFAULT_MODEL_DIR = Path(__file__).resolve().parent / "models" / MODEL_REVISION


def file_matches(path: Path, expected: str) -> bool:
    if not path.is_file():
        return False
    with path.open("rb") as source:
        return file_digest(source, "sha256").hexdigest() == expected


def verify_model_files(directory: Path) -> tuple[Path, Path]:
    for name, expected in MODEL_FILES.items():
        if not file_matches(directory / name, expected):
            raise ValueError(f"Missing or invalid model artifact {name}; run python -m backend.download_model")
    return directory / MODEL_FILENAME, directory / CLASS_DICT_FILENAME


def download_model(directory: Path = DEFAULT_MODEL_DIR) -> None:
    directory.mkdir(parents=True, exist_ok=True)
    for name, expected in MODEL_FILES.items():
        destination = directory / name
        if file_matches(destination, expected):
            print(f"Verified cached {name}", flush=True)
            continue

        url = f"https://huggingface.co/{MODEL_REPO}/resolve/{MODEL_REVISION}/{name}"
        print(f"Downloading {name} from {MODEL_REPO}@{MODEL_REVISION}", flush=True)
        with NamedTemporaryFile(dir=directory, suffix=".part", delete=False) as target:
            temporary = Path(target.name)
        try:
            with urlopen(url, timeout=60) as response, temporary.open("wb") as target:
                copyfileobj(response, target, length=1024 * 1024)
            if not file_matches(temporary, expected):
                raise ValueError(f"SHA-256 mismatch for downloaded {name}")
            temporary.replace(destination)
        finally:
            temporary.unlink(missing_ok=True)
        print(f"Verified {name}", flush=True)


if __name__ == "__main__":
    download_model()
