"""Install the optional English pronunciation model and dictionary with pinned checksums."""
from hashlib import sha256
from pathlib import Path
from tempfile import NamedTemporaryFile
from urllib.request import urlopen

TARGET = Path(__file__).resolve().parents[2] / "data" / "speech"
MODEL = "https://huggingface.co/ron-jo/hubert-base-phoneme-en-onnx/resolve/f3bb2cd6e990ec859a9a2f7bb5e29d083893dd41/"
CMU = "https://raw.githubusercontent.com/cmusphinx/cmudict/master/"
FILES = {
    "hubert.onnx": (MODEL + "hubert_phoneme_int8.onnx", "87d0debefeef6ebbc2b5e5bcdafeeebf171714c424abe517c66cedac198eba06"),
    "cmudict.dict": (CMU + "cmudict.dict", "81917843c7f44ce2b094ac63873c2c7a4cf802040792c455ba3ca406891c3d22"),
    "LICENSE.dict": (CMU + "LICENSE", "bd4ce8e44170a5f9f481310ca85c51de3c4f851a65e679b40e603b143bd3542a"),
}

def digest(path):
    result = sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            result.update(chunk)
    return result.hexdigest()

def install():
    TARGET.mkdir(exist_ok=True, parents=True)
    for name, (url, expected) in FILES.items():
        dest = TARGET / name
        if dest.is_file() and digest(dest) == expected:
            continue
        with NamedTemporaryFile(dir=TARGET, delete=False) as tmp:
            path = Path(tmp.name)
        try:
            with urlopen(url, timeout=90) as source, path.open("wb") as output:
                for chunk in iter(lambda: source.read(1024 * 1024), b""):
                    output.write(chunk)
            if digest(path) != expected:
                raise ValueError(f"Unexpected checksum for {name}")
            path.replace(dest)
        finally:
            path.unlink(missing_ok=True)
        print(f"Installed {name}")

if __name__ == "__main__":
    install()
