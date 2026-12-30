"""Inspect staged blobs, including partial changes. Never print matching values."""
import os
from pathlib import PurePosixPath
import re
import subprocess
import sys

LOCAL_DIRS = {
    ".questions-local", ".qa-local", ".worktrees", "node_modules", "secrets",
    "playwright-report", "test-results", "blob-report",
}
LOCAL_SUFFIXES = (
    ".db", ".db-wal", ".db-shm", ".db-journal", ".sqlite", ".sqlite3",
    ".sqlite-wal", ".sqlite-shm", ".sqlite3-wal", ".sqlite3-shm", ".pfx",
    ".pem", ".key", ".p12", ".kdbx", ".dpapi", ".local.md", ".local.json", ".log",
)
RULES = {
    "private key": re.compile(rb"-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----"),
    "model or source-control token": re.compile(
        rb"(?<![\w-])(?:sk-(?:proj-)?[a-zA-Z0-9_-]{24,}|gh[pousr]_[a-zA-Z0-9]{35,}|github_pat_[a-zA-Z0-9_]{60,})"
    ),
    "personal home path": re.compile(
        rb"(?i)(?:[a-z]:[\\/]+users[\\/]+|(?<![\w/])/(?:home|Users)/)[a-z0-9][a-z0-9_.-]*[\\/]"
    ),
    "SQLite database": re.compile(rb"\ASQLite format 3\x00"),
}


def local_path(name):
    path = PurePosixPath(name.lower())
    return (
        (path.name == ".env" or path.name.startswith(".env.")) and path.name != ".env.example"
        or path.name in {"id_rsa", "id_ed25519", "credentials.json"}
        or path.name.endswith(LOCAL_SUFFIXES)
        or path.parts[0] in {"data", "media", "dist"}
        or path.parts[:2] == ("frontend", "dist")
        or bool(LOCAL_DIRS.intersection(path.parts[:-1]))
    )


def findings(name, data, retired=()):
    if local_path(name):
        yield "local-only file"
    for label, pattern in RULES.items():
        if pattern.search(data):
            yield label
    if retired:
        normalized = name.encode().lower() + b"\n" + data.lower()
        if any(word.lower() in normalized for word in retired if word):
            yield "retired identifier"


def scan():
    retired = [s.strip().encode() for s in os.getenv("AIELTS_RETIRED_NAMES", "").split(",") if s.strip()]
    index = subprocess.check_output(["git", "ls-files", "--stage", "-z"])
    failed = False
    count = 0
    with subprocess.Popen(["git", "cat-file", "--batch"], stdin=subprocess.PIPE, stdout=subprocess.PIPE) as git:
        for entry in index.split(b"\0"):
            if not entry:
                continue
            header, raw_path = entry.split(b"\t", 1)
            mode, oid, stage = header.split()
            if stage != b"0" or mode == b"160000":
                raise ValueError("Resolve unmerged files and review submodules separately")
            git.stdin.write(oid + b"\n")
            git.stdin.flush()
            response = git.stdout.readline().split()
            if len(response) != 3 or response[1] != b"blob":
                raise ValueError("Cannot inspect staged blob")
            data = git.stdout.read(int(response[2]))
            if git.stdout.read(1) != b"\n":
                raise ValueError("Incomplete blob")
            count += 1
            name = raw_path.decode("utf-8", "replace")
            for label in findings(name, data, retired):
                print(f"{ascii(name)} - {label}", file=sys.stderr)
                failed = True
        git.stdin.close()
        if git.wait():
            raise ValueError("Failed to read Git objects")
    print(f"Checked {count} staged files")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(scan())
