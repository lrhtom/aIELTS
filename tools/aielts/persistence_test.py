"""Exercise both normal and abrupt container recreation with synthetic data only."""
import base64
import json
import os
from pathlib import Path
import secrets
import subprocess
import time

ROOT = Path(__file__).resolve().parents[2]


def main():
    project = "aielts-probe-" + secrets.token_hex(8)
    env = os.environ.copy()
    for name in ("MYSQL_PASSWORD", "MYSQL_ROOT_PASSWORD", "AMQP_PASSWORD"):
        env[name] = secrets.token_hex(24)
    for name in ("SESSION_SECRET", "ENCRYPTION_KEY"):
        env[name] = base64.b64encode(secrets.token_bytes(32)).decode()
    command = ["docker", "compose", "--project-name", project, "-f", "compose.aielts.yaml",
               "-f", "compose.aielts.volumes.yaml"]

    def compose(*args, data=None):
        result = subprocess.run([*command, *args], cwd=ROOT, env=env, text=True, input=data,
                                stdout=subprocess.PIPE, check=True, timeout=240)
        return result.stdout.strip()

    def sql(statement):
        return compose("exec", "-T", "mysql", "sh", "-c",
                       'MYSQL_PWD="$MYSQL_PASSWORD" mysql --protocol=tcp -h127.0.0.1 -uaielts -N -B aielts',
                       data=statement)

    def redis(*args):
        return compose("exec", "-T", "redis", "redis-cli", "--raw", *args)

    def start():
        compose("up", "--wait", "--wait-timeout", "180", "--pull", "never",
                "--force-recreate", "mysql", "redis")
        for service, target in [("mysql", "/var/lib/mysql"), ("redis", "/data")]:
            cid = compose("ps", "-q", service)
            mounts = json.loads(subprocess.check_output(
                ["docker", "inspect", "--format", "{{json .Mounts}}", cid], env=env))
            if not any(m["Destination"] == target and m["Type"] == "volume"
                       and m["Name"].startswith(project + "_") for m in mounts):
                raise RuntimeError("Unexpected storage for test project")
        for _ in range(60):
            try:
                if sql("SELECT 1;") == "1" and redis("PING") == "PONG":
                    return
            except subprocess.CalledProcessError:
                pass
            time.sleep(1)
        raise RuntimeError("Storage failed to start")

    config = json.loads(compose("config", "--format", "json"))
    for service in ("mysql", "redis"):
        volumes = config["services"][service]["volumes"]
        if len(volumes) != 1 or volumes[0]["type"] != "volume":
            raise RuntimeError("Refusing to use existing host data")
        volume = config["volumes"][volumes[0]["source"]]
        if volume.get("external") or not volume["name"].startswith(project + "_"):
            raise RuntimeError("Refusing to use external data")
    try:
        start()
        sql("CREATE TABLE probe (id INT PRIMARY KEY, value VARCHAR(64)) ENGINE=InnoDB;")
        for mode in ("normal", "abrupt"):
            token = secrets.token_hex(24)
            sql(f"REPLACE INTO probe VALUES (1,'{token}');")
            if redis("SET", "probe", token, "EX", "900") != "OK":
                raise RuntimeError("Probe write failed")
            time.sleep(3)
            if mode == "abrupt":
                compose("kill", "-s", "SIGKILL", "mysql", "redis")
            start()
            if sql("SELECT value FROM probe WHERE id=1;") != token:
                raise RuntimeError("MySQL probe mismatch")
            if redis("GET", "probe") != token or not 0 < int(redis("TTL", "probe")) < 900:
                raise RuntimeError("Redis probe mismatch")
            print(f"{mode} recreation restored both probes with TTL", flush=True)
    finally:
        compose("down", "--volumes", "--timeout", "20")


if __name__ == "__main__":
    main()
