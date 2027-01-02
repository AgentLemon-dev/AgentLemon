"""Extract the PR artifact as bounded data. Run only from the trusted checkout."""

import shutil
import stat
import sys
import zipfile
from pathlib import Path, PurePosixPath

MAX_BYTES = 16 * 1024 * 1024
MAX_FILES = 2000


def extract(archive, destination):
    seen = set()
    with zipfile.ZipFile(archive) as bundle:
        files = bundle.infolist()
        if len(files) > MAX_FILES or sum(file.file_size for file in files) > MAX_BYTES:
            raise ValueError("Practice artifact exceeded its size limit.")
        for file in files:
            path = PurePosixPath(file.filename)
            mode = stat.S_IFMT(file.external_attr >> 16)
            allowed_path = (
                path.parts[:1] == ("dist-practice",)
                or path.parts in (("firestore.rules",), ("firestore.indexes.json",))
            )
            if (
                not allowed_path
                or "\\" in file.filename
                or any(part.startswith(".") for part in path.parts)
                or mode not in (0, stat.S_IFREG, stat.S_IFDIR)
                or path in seen
                or path.parts[:2] == ("dist-practice", "__")
            ):
                raise ValueError("Practice artifact contained an unexpected entry.")
            seen.add(path)
            target = destination.joinpath(*path.parts)
            if file.is_dir():
                target.mkdir(parents=True, exist_ok=True)
            else:
                target.parent.mkdir(parents=True, exist_ok=True)
                with bundle.open(file) as source, target.open("xb") as output:
                    shutil.copyfileobj(source, output)
    for required in ("dist-practice/index.html", "firestore.rules", "firestore.indexes.json"):
        if not (destination / required).is_file():
            raise ValueError("Practice artifact is missing a required file.")


if __name__ == "__main__":
    extract(sys.argv[1], Path(sys.argv[2]))
