"""Windows offline backup and non-destructive restore drill for local.py.

Requires pywin32, PyNaCl, PyMySQL and MySQL 8 clients. Keep the Windows user
profile and the sealed application encryption key recoverable independently.
Never use a development backup as the only copy of production data.
"""
import argparse
from contextlib import contextmanager
import hashlib
import io
import json
import os
from pathlib import Path
import re
import secrets
import socket
import subprocess
import time

from nacl import bindings as sodium
import pymysql
import win32crypt

from local import HOME, HOST, MYSQL_PORT, PROJECT, read_secret, start_database

BIN = Path(os.getenv("MYSQL_TOOLS", "E:/devtools/mysql-8.0.45-winx64/bin"))
SOURCE = "aielts_local"
BLOCK = 1024 * 1024
FINAL = sodium.crypto_secretstream_xchacha20poly1305_TAG_FINAL


def seal(source, dest, key, label):
    state = sodium.crypto_secretstream_xchacha20poly1305_state()
    digest = hashlib.sha256()
    with dest.open("xb") as output:
        output.write(sodium.crypto_secretstream_xchacha20poly1305_init_push(state, key))
        while True:
            block = source.read(BLOCK)
            digest.update(block)
            tag = 0 if block else FINAL
            data = sodium.crypto_secretstream_xchacha20poly1305_push(state, block, label, tag)
            output.write(len(data).to_bytes(4, "big"))
            output.write(data)
            if not block:
                return digest.hexdigest()


def unseal(source, output, key, label):
    state = sodium.crypto_secretstream_xchacha20poly1305_state()
    digest = hashlib.sha256()
    with source.open("rb") as stream:
        header = stream.read(sodium.crypto_secretstream_xchacha20poly1305_HEADERBYTES)
        sodium.crypto_secretstream_xchacha20poly1305_init_pull(state, header, key)
        while True:
            length = int.from_bytes(stream.read(4), "big")
            if not 0 < length <= BLOCK + sodium.crypto_secretstream_xchacha20poly1305_ABYTES:
                raise ValueError("Incomplete or invalid backup")
            data, tag = sodium.crypto_secretstream_xchacha20poly1305_pull(state, stream.read(length), label)
            if tag == FINAL:
                if data or stream.read(1):
                    raise ValueError("Invalid backup ending")
                return digest.hexdigest()
            digest.update(data)
            if output is not None:
                output.write(data)


def inventory(cursor, schema):
    cursor.execute("SELECT table_name FROM information_schema.tables WHERE table_schema=%s", (schema,))
    tables = [row[0] for row in cursor.fetchall()]
    if not tables:
        raise ValueError("Missing database")
    result = {}
    for table in tables:
        if not re.fullmatch(r"[a-zA-Z0-9_]+", table):
            raise ValueError("Unexpected table name")
        name = f"`{schema}`.`{table}`"
        cursor.execute("SELECT COUNT(*) FROM " + name)
        count = cursor.fetchone()[0]
        cursor.execute("CHECKSUM TABLE " + name + " EXTENDED")
        checksum = cursor.fetchone()[1]
        if checksum is None:
            raise ValueError("Table checksum unavailable")
        result[table] = [count, checksum]
    return result


def client(name, user):
    return [str(BIN / (name + ".exe")), "--no-defaults", "--protocol=tcp",
            "--host=" + HOST, "--port=" + str(MYSQL_PORT), "--user=" + user,
            "--default-character-set=utf8mb4", "--max-allowed-packet=256M"]


def backup(folder, login):
    if folder.is_relative_to(PROJECT) or folder.is_relative_to(HOME):
        raise ValueError("Choose a destination outside the project and live database directory")
    folder.mkdir(parents=True, exist_ok=False)
    key = sodium.crypto_secretstream_xchacha20poly1305_keygen()
    (folder / "key.dpapi").write_bytes(win32crypt.CryptProtectData(
        key, "aIELTS local recovery", None, None, None, 1))
    with pymysql.connect(host=HOST, port=MYSQL_PORT, user="app", password=login["app"],
                         autocommit=True) as db, db.cursor() as cursor:
        tables = inventory(cursor, SOURCE)
        args = client("mysqldump", "app") + ["--single-transaction", "--quick", "--no-tablespaces",
                "--skip-lock-tables", "--hex-blob", "--set-gtid-purged=OFF", SOURCE]
        with subprocess.Popen(args, stdout=subprocess.PIPE, env={**os.environ, "MYSQL_PWD": login["app"]}) as proc:
            sql_digest = seal(proc.stdout, folder / "db.enc", key, b"sql")
            if proc.wait():
                raise RuntimeError("MySQL dump failed")
        files = []
        media = (HOME / "media").resolve()
        for path in sorted(media.rglob("*")):
            if not path.resolve().is_relative_to(media) or path.is_symlink():
                raise ValueError("Linked media is unsupported")
            if path.is_file():
                label = path.relative_to(media).as_posix()
                with path.open("rb") as source:
                    digest = seal(source, folder / f"{len(files)}.enc", key, label.encode())
                files.append([label, digest])
        if tables != inventory(cursor, SOURCE):
            raise ValueError("Database changed during backup. Stop all writers and retry.")
    report = dict(tables=tables, files=files, sql=sql_digest,
                  encryption=hashlib.sha256(read_secret("encryption.dpapi")).hexdigest())
    seal(io.BytesIO(json.dumps(report).encode()), folder / "complete.enc", key, b"manifest")
    print(f"Encrypted {len(tables)} tables and {len(files)} media files")


@contextmanager
def isolated_database():
    # Only use the local Docker Desktop Linux engine. No host ports or volumes.
    docker = ["docker", "--host", "npipe:////./pipe/dockerDesktopLinuxEngine"]
    password = secrets.token_hex(32)
    env = {**os.environ, "MYSQL_ROOT_PASSWORD": password, "MYSQL_PWD": password}
    args = docker + ["run", "--pull=never", "--detach", "--rm", "--network=none",
                     "--tmpfs", "/var/lib/mysql:size=1g", "-e", "MYSQL_ROOT_PASSWORD",
                     "-e", "MYSQL_DATABASE=drill", "mysql:8.4", "--skip-log-bin",
                     "--performance-schema=OFF", "--innodb-buffer-pool-size=64M"]
    container = subprocess.check_output(args, env=env, text=True).strip()
    if not re.fullmatch("[0-9a-f]{64}", container):
        raise RuntimeError("Missing drill container ID")
    try:
        command = docker + ["exec", "-i", "-e", "MYSQL_PWD", container, "mysql", "--no-defaults",
                            "--protocol=TCP", "--host=127.0.0.1", "--user=root", "--batch", "-N",
                            "--binary-mode", "--local-infile=0", "--max-allowed-packet=256M", "drill"]
        for _ in range(90):
            ping = subprocess.run(command, input=b"SELECT 1;", stdout=subprocess.DEVNULL,
                                  stderr=subprocess.DEVNULL, env=env)
            if ping.returncode == 0:
                yield command, env
                return
            time.sleep(1)
        raise RuntimeError("Isolated MySQL startup failed")
    finally:
        subprocess.run(docker + ["stop", "--time", "20", container],
                       stdout=subprocess.DEVNULL, check=True)


def validate_restored(command, env, tables):
    def query(sql):
        output = subprocess.check_output(command, input=sql.encode(), env=env,
                                         stderr=subprocess.DEVNULL)
        return output.decode().splitlines()

    if set(query("SHOW TABLES;")) != set(tables):
        raise ValueError("Restored table list mismatch")
    statements = []
    for table in tables:
        if not re.fullmatch(r"[a-zA-Z0-9_]+", table):
            raise ValueError("Unexpected table name")
        statements.append(f"SELECT COUNT(*) FROM `{table}`; CHECKSUM TABLE `{table}` EXTENDED;")
    results = query("\n".join(statements))
    if len(results) != 2 * len(tables):
        raise ValueError("Incomplete restore inventory")
    for index, (table, expected) in enumerate(tables.items()):
        name, checksum = results[2 * index + 1].split("\t")
        if name != "drill." + table or [int(results[2 * index]), int(checksum)] != expected:
            raise ValueError("Restored inventory mismatch for " + table)


def drill(folder):
    start = time.monotonic()
    key = win32crypt.CryptUnprotectData((folder / "key.dpapi").read_bytes(), None, None, None, 1)[1]
    data = io.BytesIO()
    unseal(folder / "complete.enc", data, key, b"manifest")
    report = json.loads(data.getvalue())
    if report["encryption"] != hashlib.sha256(read_secret("encryption.dpapi")).hexdigest():
        raise ValueError("Local encryption key mismatch")
    for index, (label, digest) in enumerate(report["files"]):
        if unseal(folder / f"{index}.enc", None, key, label.encode()) != digest:
            raise ValueError("Media digest mismatch")
    if unseal(folder / "db.enc", None, key, b"sql") != report["sql"]:
        raise ValueError("SQL digest mismatch")
    with isolated_database() as (args, env):
        with subprocess.Popen(args, stdin=subprocess.PIPE, stderr=subprocess.DEVNULL, env=env) as proc:
            digest = unseal(folder / "db.enc", proc.stdin, key, b"sql")
            proc.stdin.close()
            if proc.wait() or digest != report["sql"]:
                raise RuntimeError("Isolated import failed")
        validate_restored(args, env, report["tables"])
    print(f"Restored and verified {len(report['tables'])} tables, checked {len(report['files'])} media files "
          f"in {time.monotonic() - start:.1f}s")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("operation", choices=["backup", "drill"])
    parser.add_argument("directory", type=Path)
    args = parser.parse_args()
    if args.operation == "backup":
        with socket.socket() as check:
            if check.connect_ex((HOST, 18188)) == 0:
                raise SystemExit("Stop the local application and all writers before backup.")
        start_database()
        backup(args.directory.resolve(), json.loads(read_secret("login.dpapi")))
    else:
        drill(args.directory.resolve())


if __name__ == "__main__":
    main()
