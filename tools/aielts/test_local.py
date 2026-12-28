"""Offline regression checks for the Windows npm launcher."""
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest.mock import patch

import local


class LauncherTests(unittest.TestCase):
    def test_isolated_build_keeps_last_good_entry_on_failure(self):
        with tempfile.TemporaryDirectory() as directory:
            project = Path(directory)
            frontend = project / "frontend"
            entry = frontend / "dist/index.html"
            entry.parent.mkdir(parents=True)
            entry.write_text("previous", encoding="utf-8")
            (frontend / "package-lock.json").write_text("{}", encoding="utf-8")
            with patch.object(local, "PROJECT", project), patch.object(local.shutil, "which", return_value="npm.cmd"), \
                    patch.object(subprocess, "run") as run:
                run.side_effect = [subprocess.CompletedProcess([], 0), subprocess.CalledProcessError(1, [])]
                with self.assertRaises(subprocess.CalledProcessError):
                    local.build_frontend()
                self.assertNotEqual(run.call_args.kwargs["cwd"], frontend)
            self.assertEqual(entry.read_text(encoding="utf-8"), "previous")

    def test_existing_services_do_not_require_docker(self):
        env = {"AIELTS_REDIS_URL": "redis://localhost", "AIELTS_AMQP_URL": "amqp://localhost"}
        with patch.object(local.shutil, "which", return_value=None):
            local.start_services(env)

    def test_busy_port_stops_before_bootstrap(self):
        with patch.object(local.sys, "argv", ["local.py", "--auto-build"]), \
                patch.object(local.os, "chdir"), patch.object(local, "listening", return_value=True), \
                patch.object(local, "frontend_needs_build") as needs_build:
            with self.assertRaisesRegex(SystemExit, "18188 is in use"):
                local.main()
            needs_build.assert_not_called()

    def test_only_missing_service_starts_and_waits(self):
        env = {"AIELTS_REDIS_URL": "redis://localhost"}
        with patch.object(local.shutil, "which", return_value="docker.exe"), \
                patch.object(local, "service_password", return_value="dummy-password"), \
                patch.object(subprocess, "run") as run:
            run.return_value.returncode = 0
            local.start_services(env)
        command = run.call_args.args[0]
        self.assertIn("--wait", command)
        self.assertNotIn("redis", command)
        self.assertEqual(command[-1], "rabbit")
        self.assertNotIn("dummy-password", " ".join(command))
        self.assertEqual(env["AIELTS_REDIS_URL"], "redis://localhost")
        self.assertIn("127.0.0.1:35672", env["AIELTS_AMQP_URL"])

    def test_failed_health_check_does_not_start_server(self):
        env = {}
        with patch.object(local.shutil, "which", return_value="docker.exe"), \
                patch.object(local, "service_password", return_value="dummy-password"), \
                patch.object(subprocess, "run") as run:
            run.side_effect = [subprocess.CompletedProcess([], 0), subprocess.CalledProcessError(1, [])]
            with self.assertRaises(subprocess.CalledProcessError):
                local.start_services(env)
        self.assertEqual(env, {})

    def test_stream_flag_is_independent_of_provider(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / ".env"
            path.write_text("AIELTS_MODEL_KEY=unused\nAIELTS_AGENT_STREAM=0\n", encoding="utf-8")
            env = {"AIELTS_MODEL_URL": "http://localhost"}
            local.load_model_settings(env, path)
            self.assertNotIn("AIELTS_MODEL_KEY", env)
            self.assertEqual(env["AIELTS_AGENT_STREAM"], "0")
            env["AIELTS_AGENT_STREAM"] = "1"
            local.load_model_settings(env, path)
            self.assertEqual(env["AIELTS_AGENT_STREAM"], "1")


if __name__ == "__main__":
    unittest.main()
