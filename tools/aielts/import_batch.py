"""Stream a DPAPI-protected snapshot to the local Go importer without plaintext files."""
import base64
import hashlib
import json
import os
from pathlib import Path
import shutil
import sqlite3
import subprocess
import sys

import win32crypt


def database(manifest, name):
    if Path(name).name != name or not name.endswith(".dpapi"):
        raise ValueError("Invalid batch filename")
    blob = manifest.with_name(name).read_bytes()
    data = win32crypt.CryptUnprotectData(blob, None, None, None, 1)[1]
    if not name.endswith("-" + hashlib.sha256(data).hexdigest()[:16] + ".dpapi"):
        raise ValueError("Snapshot digest mismatch")
    db = sqlite3.connect(":memory:")
    db.deserialize(data)
    db.execute("PRAGMA query_only=ON")
    db.row_factory = sqlite3.Row
    if db.execute("PRAGMA integrity_check").fetchone()[0] != "ok":
        raise ValueError("Invalid database")
    return db


def source_rows(db, media, name):
    if name == "media_assets":
        for index, row in enumerate(media.execute("SELECT * FROM assets ORDER BY path"), 1):
            if hashlib.sha256(row["content"]).hexdigest() != row["sha256"]:
                raise ValueError("Media digest mismatch")
            yield dict(id=index, path=row["path"], sha256=row["sha256"],
                       content=base64.b64encode(row["content"]).decode("ascii"))
        return
    if not name.isidentifier():
        raise ValueError("Invalid table")
    for row in db.execute("SELECT * FROM " + name + " ORDER BY id"):
        if {"password", "jwt_token_id", "api_key_encrypted"}.intersection(row.keys()):
            raise ValueError("Credential columns must be removed before importing")
        yield dict(row)


def stream(manifest, output):
    report = json.loads(manifest.read_text(encoding="utf8"))
    if report["balance_mismatches"] or report["cross_account_errors"]:
        raise ValueError("Unreconciled source data")
    db = database(manifest, report["database"])
    media = database(manifest, report["media"])
    counts = report["tables"]
    if sum(counts.values()) != report["total"]:
        raise ValueError("Inconsistent manifest")
    counts["media_assets"] = report["files"]
    plans = dict(db.execute("SELECT id, user_id FROM vocab_learning_plans"))
    books = dict(db.execute("SELECT id, user_id FROM vocabulary_notebooks"))
    entries = {key: books[book] for key, book in db.execute(
        "SELECT id, notebook_id FROM vocabulary_notebook_words")}

    def send(value):
        output.write(json.dumps(value, ensure_ascii=False, allow_nan=False,
                                sort_keys=True, separators=(",", ":")).encode() + b"\n")

    send(counts)
    for name in sorted(counts):
        for row in source_rows(db, media, name):
            owner = row.get("user_id") or 0
            if name == "user_profiles":
                owner = row["id"]
            elif name == "vocab_learning_plan_entries":
                owner = plans[row["plan_id"]]
            elif name == "vocabulary_notebook_words":
                owner = books[row["notebook_id"]]
            elif name == "vocab_notebook_word_tags":
                owner = entries[row["notebook_word_id"]]
            send(dict(collection=name, id=row["id"], owner=owner, payload=row))


if __name__ == "__main__":
    if len(sys.argv) != 2 or os.getenv("DB_DRIVER") != "mysql":
        raise SystemExit("Set DB_DRIVER=mysql and pass a batch manifest path")
    manifest = Path(sys.argv[1]).resolve()
    root = Path(__file__).resolve().parents[2]
    if shutil.disk_usage(root).free < 1 << 30:
        raise SystemExit("Less than 1 GiB free on the project volume. Import stopped.")
    local = os.getenv("LOCALAPPDATA")
    if local and shutil.disk_usage(local).free < 1 << 30:
        raise SystemExit("Less than 1 GiB free on the local data volume. Import stopped.")
    with subprocess.Popen(["go", "run", "./cmd/aielts-migrate", "import"],
                          cwd=root, stdin=subprocess.PIPE) as proc:
        try:
            stream(manifest, proc.stdin)
        finally:
            proc.stdin.close()
        raise SystemExit(proc.wait())
