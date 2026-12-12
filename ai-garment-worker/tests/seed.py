"""Upload an evaluation album through signed URLs and replay its completion receipt."""

import argparse
import io
import json
from pathlib import Path
from urllib.parse import urlparse
from urllib.request import Request, urlopen
from uuid import uuid4

from PIL import Image


def request(url, body=None, method=None, headers=None):
    if urlparse(url).hostname not in {"127.0.0.1", "localhost", "::1"}:
        raise ValueError("Local fixtures require a loopback API and object store")
    headers = dict(headers or {})
    if isinstance(body, dict):
        body = json.dumps(body).encode()
        headers["Content-Type"] = "application/json"
    with urlopen(
        Request(url, data=body, method=method, headers=headers), timeout=30
    ) as response:
        return response.read()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("photos", type=Path)
    parser.add_argument("owner_token", type=Path)
    parser.add_argument("manifest", type=Path)
    parser.add_argument("--api", default="http://127.0.0.1:8080")
    parser.add_argument(
        "--distractors", type=Path, help="Experiment's segmented/crops directory"
    )
    args = parser.parse_args()
    files = {p.name: p.read_bytes() for p in sorted(args.photos.glob("*.jpg"))}
    if args.distractors:
        for path in sorted(args.distractors.glob("*/*.png")):
            if path.parent.name != "upper":
                stream = io.BytesIO()
                with Image.open(path) as image:
                    image.convert("RGB").save(stream, "JPEG")
                files[path.parent.name + "-" + path.stem + ".jpg"] = stream.getvalue()
    if not 1 <= len(files) <= 50:
        parser.error("Supply between 1 and 50 test photos")
    auth = {"Authorization": "Bearer " + args.owner_token.read_text().strip()}
    albums = args.api + "/api/albums"
    album = json.loads(request(albums, {"title": "上装检索验收"}, headers=auth))["id"]
    base = albums + "/" + album
    urls = json.loads(
        request(
            base + "/upload-urls",
            {"fileSizes": [len(raw) for raw in files.values()]},
            headers=auth,
        )
    )
    if len(urls) != len(files):
        raise RuntimeError("Insufficient test album capacity")
    names = {}
    items = []
    for i, ((name, data), url) in enumerate(zip(files.items(), urls)):
        request(url, data, "PUT", {"Content-Type": "image/jpeg"})
        key = "albums/" + urlparse(url).path.split("/albums/", 1)[1]
        names[key] = name
        items.append({"storageUrl": key, "isPublic": i == 0})
    batch = base + "/uploads/" + str(uuid4()) + "/complete"
    for _ in range(2):
        request(batch, {"photographerName": "本地验收", "photos": items}, headers=auth)
    args.manifest.write_text(
        json.dumps({"album": album, "names": names}, ensure_ascii=False)
    )
    print(album)


if __name__ == "__main__":
    main()
