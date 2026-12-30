#!/usr/bin/env python3
"""Publish a local static site directory to RustFS/S3 using only Python's stdlib.

The pages.golos.casa sidecar serves the resulting objects at /<owner>/<repo>/...
No Gitea repository, Actions runner, or public-read bucket is involved.
"""
from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import hmac
import mimetypes
import os
from pathlib import Path
import urllib.error
import urllib.parse
import urllib.request

CONTENT_TYPES = {
    ".html": "text/html; charset=utf-8",
    ".htm": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "application/javascript; charset=utf-8",
    ".mjs": "application/javascript; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".md": "text/markdown; charset=utf-8",
    ".txt": "text/plain; charset=utf-8",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
    ".gif": "image/gif",
    ".xml": "application/xml; charset=utf-8",
    ".woff": "font/woff",
    ".woff2": "font/woff2",
}


def load_env_file(path: Path) -> dict[str, str]:
    if not path.is_file():
        return {}
    out: dict[str, str] = {}
    for line in path.read_text().splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        out[key.strip()] = value.strip().strip('"').strip("'")
    return out


def first_env(*names: str, fallback: dict[str, str] | None = None, default: str = "") -> str:
    for name in names:
        value = os.environ.get(name, "").strip()
        if value:
            return value
        if fallback and fallback.get(name, "").strip():
            return fallback[name].strip()
    return default


class S3Client:
    def __init__(self, endpoint: str, access_key: str, secret_key: str, region: str = "us-east-1") -> None:
        self.endpoint = endpoint.rstrip("/")
        self.access_key = access_key
        self.secret_key = secret_key
        self.region = region

    def put(self, bucket: str, key: str, data: bytes, content_type: str) -> None:
        path = f"/{bucket}/{key}"
        self._request("PUT", path, data, {"Content-Type": content_type, "Cache-Control": "no-cache"})

    def _request(self, method: str, path: str, payload: bytes, headers: dict[str, str]) -> bytes:
        parsed = urllib.parse.urlsplit(self.endpoint)
        host = parsed.netloc
        now = dt.datetime.now(dt.timezone.utc)
        amz_date = now.strftime("%Y%m%dT%H%M%SZ")
        date_stamp = now.strftime("%Y%m%d")
        payload_hash = hashlib.sha256(payload).hexdigest()
        canonical_uri = "/" + "/".join(urllib.parse.quote(part, safe="") for part in path.lstrip("/").split("/"))
        all_headers = {
            "Host": host,
            "X-Amz-Content-Sha256": payload_hash,
            "X-Amz-Date": amz_date,
            **headers,
        }
        signed_names = sorted(k.lower() for k in all_headers)
        canonical_headers = "".join(f"{name}:{str(next(v for k, v in all_headers.items() if k.lower() == name)).strip()}\n" for name in signed_names)
        signed_headers = ";".join(signed_names)
        canonical_request = "\n".join([method, canonical_uri, "", canonical_headers, signed_headers, payload_hash])
        scope = f"{date_stamp}/{self.region}/s3/aws4_request"
        string_to_sign = "\n".join(["AWS4-HMAC-SHA256", amz_date, scope, hashlib.sha256(canonical_request.encode()).hexdigest()])
        k_date = hmac.new(("AWS4" + self.secret_key).encode(), date_stamp.encode(), hashlib.sha256).digest()
        k_region = hmac.new(k_date, self.region.encode(), hashlib.sha256).digest()
        k_service = hmac.new(k_region, b"s3", hashlib.sha256).digest()
        k_signing = hmac.new(k_service, b"aws4_request", hashlib.sha256).digest()
        signature = hmac.new(k_signing, string_to_sign.encode(), hashlib.sha256).hexdigest()
        all_headers["Authorization"] = (
            f"AWS4-HMAC-SHA256 Credential={self.access_key}/{scope}, "
            f"SignedHeaders={signed_headers}, Signature={signature}"
        )
        request = urllib.request.Request(self.endpoint + canonical_uri, data=payload if method != "GET" else None, headers=all_headers, method=method)
        try:
            with urllib.request.urlopen(request, timeout=90) as response:
                return response.read()
        except urllib.error.HTTPError as error:
            detail = error.read().decode(errors="replace")[:500]
            raise RuntimeError(f"S3 {method} {path} failed ({error.code}): {detail}") from error


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, required=True)
    parser.add_argument("--prefix", required=True, help="Site key prefix, e.g. sites/serge/wod-wiki-qa")
    parser.add_argument("--bucket", default="")
    args = parser.parse_args()
    source = args.source.resolve()
    if not source.is_dir():
        raise SystemExit(f"Source directory does not exist: {source}")

    fallback = load_env_file(Path(os.environ.get("RUSTFS_ENV_FILE", "/home/serge/Projects/local-setup/stacks/rustfs/.env")))
    access = first_env("S3_ACCESS_KEY", "RUSTFS_ACCESS_KEY", fallback=fallback)
    secret = first_env("S3_SECRET_KEY", "RUSTFS_SECRET_KEY", fallback=fallback)
    if not access or not secret:
        print("[s3-site] No S3 credentials; skipped remote publish (local artifact remains ready).")
        return 0
    endpoint = first_env("S3_ENDPOINT", default="http://127.0.0.1:9100")
    if endpoint.startswith("https://s3.golos.casa"):
        endpoint = "http://127.0.0.1:9100"
    bucket = args.bucket or first_env("S3_PAGES_BUCKET", default="pages-sites")
    client = S3Client(endpoint, access, secret, first_env("S3_REGION", "RUSTFS_REGION", fallback=fallback, default="us-east-1"))

    prefix = args.prefix.strip("/")
    files = sorted(p for p in source.rglob("*") if p.is_file())
    if not files:
        raise SystemExit(f"Source directory contains no files: {source}")
    total = 0
    for file in files:
        relative = file.relative_to(source).as_posix()
        key = f"{prefix}/{relative}"
        content_type = CONTENT_TYPES.get(file.suffix.lower()) or mimetypes.guess_type(file.name)[0] or "application/octet-stream"
        data = file.read_bytes()
        client.put(bucket, key, data, content_type)
        total += len(data)
    print(f"[s3-site] Published {len(files)} files ({total:,} bytes) to s3://{bucket}/{prefix}/ via {endpoint}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
