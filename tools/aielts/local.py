"""Run this Windows development copy using the current user's sealed credentials."""
import argparse
import base64
import getpass
import json
import os
from pathlib import Path
import secrets
import shutil
import socket
import subprocess
import sys
import tempfile
import time

import win32crypt

PROJECT = Path(__file__).resolve().parents[2]
HOME = Path(os.environ["LOCALAPPDATA"]) / "aIELTS_remake" / "mysql-dev"
HOST = "127.0.0.1"
MYSQL_PORT = 33826


def read_secret(filename):
    return win32crypt.CryptUnprotectData((HOME / filename).read_bytes(), None, None, None, 1)[1]


def listening(port=MYSQL_PORT):
    try:
        with socket.create_connection((HOST, port), timeout=1):
            return True
    except OSError:
        return False


def start_database():
    if listening():
        return
    binary = os.getenv("MYSQL_TOOLS", "E:/devtools/mysql-8.0.45-winx64/bin")
    server = Path(binary) / "mysqld.exe"
    if not server.is_file() or not (HOME / "data" / "auto.cnf").exists():
        raise SystemExit("Expected an existing local MySQL data directory and MYSQL_TOOLS.")
    process = subprocess.Popen([
        str(server), "--no-defaults", "--datadir=" + str(HOME / "data"),
        "--mysqlx=OFF", "--skip-log-bin", "--innodb-buffer-pool-size=64M",
        "--innodb-redo-log-capacity=32M", "--performance-schema=OFF",
        "--log-error=local.log", "--bind-address=" + HOST, "--port=" + str(MYSQL_PORT),
        "--skip-name-resolve",
    ], creationflags=subprocess.CREATE_NO_WINDOW)
    for _ in range(90):
        if process.poll() is not None:
            break
        if listening():
            return
        time.sleep(0.5)
    raise SystemExit("MySQL startup failed. Inspect the local database log.")


def service_password(service):
    # Keep stable credentials across restarts, including RabbitMQ volume reuse.
    filename = service + ".dpapi"
    path = HOME / filename
    if not path.exists():
        sealed = win32crypt.CryptProtectData(secrets.token_bytes(32), "aIELTS " + service,
                                             None, None, None, 1)
        with path.open("xb") as output:
            output.write(sealed)
    return read_secret(filename).hex()


def start_services(env):
    services = []
    if not env.get("AIELTS_REDIS_URL"):
        services.append("redis")
    if not env.get("AIELTS_AMQP_URL"):
        services.append("rabbit")
    if not services:
        return

    docker = shutil.which("docker.exe")
    if not docker:
        raise SystemExit("Install Docker Desktop to start the local Redis and RabbitMQ services.")
    # Never send local credentials to a remote Docker context.
    engine = [docker, "--context", "desktop-linux"]
    if subprocess.run([*engine, "info", "--format", "{{.ServerVersion}}"],
                      stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL).returncode:
        print("Starting Docker Desktop...", flush=True)
        subprocess.run([docker, "desktop", "start", "--timeout", "120"], check=True)

    redis_password = service_password("redis")
    rabbit_password = service_password("rabbit")
    compose_env = dict(os.environ, LOCAL_REDIS_PASSWORD=redis_password,
                       LOCAL_RABBIT_PASSWORD=rabbit_password)
    config = PROJECT / "tools" / "aielts" / "compose.local.yaml"
    print("Waiting for local services: " + ", ".join(services), flush=True)
    subprocess.run([*engine, "compose", "-f", str(config), "up", "-d", "--wait",
                    "--wait-timeout", "120", *services], env=compose_env, check=True)
    if "redis" in services:
        env["AIELTS_REDIS_URL"] = f"redis://:{redis_password}@{HOST}:36379/0"
    if "rabbit" in services:
        env["AIELTS_AMQP_URL"] = f"amqp://aielts:{rabbit_password}@{HOST}:35672/"


def load_model_settings(env, path):
    # Keep the provider URL and credential together. An external configuration
    # must never inherit a secret for a different endpoint from the file.
    fields = {"AIELTS_MODEL_URL", "AIELTS_MODEL_NAME", "AIELTS_MODEL_KEY", "AIELTS_MODEL_ALTERNATIVES"}
    if not path.is_file():
        return
    external_provider = any(env.get(field) for field in fields)
    for line in path.read_text(encoding="utf-8-sig").splitlines():
        name, sep, value = line.partition("=")
        name = name.strip()
        if sep and name in ("AIELTS_BRAVE_SEARCH_KEY", "AIELTS_TUTOR_DAILY_TOKENS"):
            value = value.strip().strip(chr(34) + chr(39))
            if value:
                env.setdefault(name, value)
            continue
        if not sep or (name != "AIELTS_AGENT_STREAM" and (name not in fields or external_provider)):
            continue
        value = value.strip()
        if len(value) >= 2 and value[0] in ("'", '"') and value[-1] == value[0]:
            value = value[1:-1]
        if name == "AIELTS_AGENT_STREAM":
            if value in ("0", "1"):
                env.setdefault(name, value)
        else:
            env[name] = value


def environment(port=18188):
    # Never replace an encryption key. An absent or mismatched key requires recovery.
    login = json.loads(read_secret("login.dpapi"))
    key = read_secret("encryption.dpapi")
    path = HOME / "session.dpapi"
    if not path.exists():
        with path.open("xb") as output:
            output.write(win32crypt.CryptProtectData(secrets.token_bytes(32), "aIELTS session",
                                                    None, None, None, 1))
    env = os.environ.copy()
    env.setdefault("AIELTS_OPEN_REGISTRATION", "1")
    env.update(DB_DRIVER="mysql", AUTO_MIGRATE="1",
               DB_DSN=f"app:{login['app']}@tcp({HOST}:{MYSQL_PORT})/aielts_local",
               ENCRYPTION_KEY=base64.b64encode(key).decode(),
               SESSION_SECRET=base64.b64encode(read_secret("session.dpapi")).decode(),
               HTTP_ADDR=f"{HOST}:{port}", BASE_URL=f"http://{HOST}:{port}",
               MEDIA_DIR=str(HOME / "media"), TRUSTED_PROXIES="", AIELTS_LOCAL_AI="1")
    return env


def frontend_needs_build():
    frontend = PROJECT / "frontend"
    entry = frontend / "dist" / "index.html"
    if not entry.is_file() or not (frontend / "dist" / "assets").is_dir():
        return True
    built = entry.stat().st_mtime_ns
    sources = (path for path in frontend.iterdir() if path.is_file())
    if any(path.stat().st_mtime_ns > built for path in sources):
        return True
    return any(path.stat().st_mtime_ns > built
               for name in ("src", "public")
               for path in (frontend / name).rglob("*")
               if path.is_file() and frontend / "src" / "tests" not in path.parents)


def build_frontend():
    npm = shutil.which("npm.cmd")
    if not npm:
        raise SystemExit("npm is required to build the frontend.")
    frontend = PROJECT / "frontend"
    vite = frontend / "node_modules/.bin/vite.cmd"
    lock = frontend / "package-lock.json"
    if vite.is_file() and vite.stat().st_mtime_ns >= lock.stat().st_mtime_ns:
        subprocess.run([npm, "run", "build"], cwd=frontend, check=True)
        return

    # Windows can keep native modules locked while an editor or test runner
    # is open. Install into an isolated directory instead of deleting them.
    print("Building UI with an isolated install from package-lock.json...", flush=True)
    with tempfile.TemporaryDirectory(prefix="aielts-ui-") as directory:
        work = Path(directory) / "frontend"
        shutil.copytree(frontend, work, ignore=shutil.ignore_patterns("node_modules", "dist", ".git"))
        subprocess.run([npm, "ci", "--prefer-offline", "--no-audit", "--no-fund", "--ignore-scripts"],
                       cwd=work, check=True)
        subprocess.run([npm, "run", "build"], cwd=work, check=True)
        # Publish the entry last. Failed builds must not mark the old UI as current.
        dist = frontend / "dist"
        shutil.copytree(work / "dist", dist, dirs_exist_ok=True, ignore=shutil.ignore_patterns("index.html"))
        shutil.copy2(work / "dist/index.html", dist / "index.html")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("operation", choices=["serve", "verify", "bind", "provision", "check", "activate"], default="serve", nargs="?")
    parser.add_argument("--port", type=int, default=18188, help="Local HTTP port")
    parser.add_argument("--verified-owner", type=int)
    parser.add_argument("--target")
    parser.add_argument("--build", action="store_true", help="Build the frontend before serving")
    parser.add_argument("--auto-build", action="store_true", help="Build when the frontend changed")
    args = parser.parse_args()
    os.chdir(PROJECT)
    if args.operation == "serve":
        if not 1 <= args.port <= 65535:
            parser.error("Expected a port between 1 and 65535.")
        if listening(args.port):
            raise SystemExit(f"Port {args.port} is in use. Stop the previous server with Ctrl+C before restarting.")
    if args.build or (args.auto_build and frontend_needs_build()):
        build_frontend()
    if args.operation == "serve" and not (PROJECT / "frontend/dist/index.html").is_file():
        raise SystemExit("Missing frontend build. Run this command with --build.")
    env = environment(args.port)
    start_database()
    if args.operation in ("provision", "check", "activate"):
        data = None
        if args.operation == "activate":
            if not sys.stdin.isatty():
                raise SystemExit("Activation requires an interactive terminal.")
            username = input("已核实归属的旧用户名: ").strip()
            password = getpass.getpass("为此账号设置新密码（至少 8 位）: ")
            if not username or not password or password != getpass.getpass("确认新密码: "):
                raise SystemExit("请检查用户名和两次密码输入。")
            data = json.dumps(dict(username=username, password=password)).encode()
        result = subprocess.run(["go", "run", "-buildvcs=false", "./cmd/aielts-migrate", args.operation],
                                env=env, input=data)
        if result.returncode == 0 and args.operation == "activate":
            print("已激活，请使用旧用户名和新密码在学生端登录。")
        raise SystemExit(result.returncode)
    if args.operation == "verify":
        manifests = list((PROJECT / "data/migration").glob("batch-*.json"))
        if len(manifests) != 1:
            raise SystemExit("Expected exactly one source batch.")
        for script in ["import_batch.py", "project_batch.py"]:
            subprocess.run([sys.executable, "-B", str(Path(__file__).with_name(script)),
                            str(manifests[0])], env=env, check=True)
        return
    if args.operation == "bind":
        if not args.verified_owner or not args.target:
            parser.error("Binding requires --verified-owner and --target after verification.")
        cmd = ["go", "run", "./cmd/aielts-migrate", "-verified-owner", str(args.verified_owner),
               "-target", args.target, "bind"]
    else:
        start_services(env)
        load_model_settings(env, PROJECT / ".env")
        print("Starting local aIELTS UI, API and classroom worker at " + env["BASE_URL"], flush=True)
        cmd = ["go", "run", "-buildvcs=false", "./cmd/engram", "serve"]
    raise SystemExit(subprocess.call(cmd, env=env))


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        raise SystemExit(130)
    except subprocess.CalledProcessError as error:
        raise SystemExit(f"Startup step failed with exit code {error.returncode}. See the output above.")
