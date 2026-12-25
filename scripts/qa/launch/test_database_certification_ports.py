"""Local socket/config fixture; no Docker/provider/network service changes."""
from copy import deepcopy
import importlib.util
import os
from pathlib import Path
import socket
import subprocess
import sys
import tempfile
import tomllib
import unittest

ROOT = Path(__file__).resolve().parents[3]
CONFIG = ROOT / "supabase/config.toml"
SCRIPT = ROOT / "scripts/qa/launch/isolated/database-certification-ports.py"
spec = importlib.util.spec_from_file_location("cert_ports", SCRIPT)
ports = importlib.util.module_from_spec(spec)
spec.loader.exec_module(ports)


class PortIsolationTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.path = Path(self.temp.name) / "supabase" / "config.toml"
        self.path.parent.mkdir()
        self.path.write_bytes(CONFIG.read_bytes())
        self.original = self.path.read_bytes()

    def test_real_old_pop3_and_first_aux_port_occupied(self):
        with socket.socket() as old, socket.socket() as reserved:
            old.bind(("0.0.0.0", 54326))
            first = next(p for p in range(25420, 32000) if self.can_bind(p))
            reserved.bind(("0.0.0.0", first))
            selected = ports.prepare(self.path, (32768, 60999), range(first, 32000))
            self.assertEqual(len(set(selected)), 6)
            self.assertNotIn(first, selected)
            self.assertNotIn(54326, selected)
            self.assertTrue(all(25420 <= p < 32000 for p in selected))
            expected = deepcopy(tomllib.loads(self.original.decode()))
            for (section, key, _), port in zip(ports.AUX, selected, strict=True):
                expected[section][key] = port
            self.assertEqual(tomllib.loads(self.path.read_text()), expected)
            self.assertEqual(expected["db"]["port"], 54322)
            held = []
            try:
                for p in selected:
                    listener = socket.socket()
                    held.append(listener)
                    listener.bind(("0.0.0.0", p))
            finally:
                for listener in held:
                    listener.close()
            self.assertEqual(old.getsockname()[1], 54326)

    @staticmethod
    def can_bind(port):
        with socket.socket() as s:
            try:
                s.bind(("0.0.0.0", port))
                return True
            except OSError:
                return False

    def test_pinned_db_port_busy_does_not_mutate_or_kill(self):
        with socket.socket() as busy:
            busy.bind(("0.0.0.0", 54322))
            with self.assertRaisesRegex(RuntimeError, "Pinned disposable database"):
                ports.prepare(self.path, (32768, 60999))
            self.assertEqual(self.path.read_bytes(), self.original)
            self.assertEqual(busy.getsockname()[1], 54322)

    def test_no_non_ephemeral_port_fails_without_mutation(self):
        with self.assertRaisesRegex(RuntimeError, "No free non-ephemeral"):
            ports.prepare(self.path, (25420, 31999))
        self.assertEqual(self.path.read_bytes(), self.original)

    def test_wrong_project_and_missing_expected_port_fail_closed(self):
        for changed in (
            self.original.replace(b"playbook-platform-local", b"other-project"),
            self.original.replace(b"pop3_port = 54326", b"pop3_port = 54327"),
            self.original.replace(b"port = 54322", b"port = 54329"),
        ):
            self.path.write_bytes(changed)
            with self.assertRaises(ValueError):
                ports.prepare(self.path, (32768, 60999))
            self.assertEqual(self.path.read_bytes(), changed)

    def test_entrypoint_requires_ci_and_changes_only_disposable_copy(self):
        env = dict(os.environ, GITHUB_ACTIONS="false")
        denied = subprocess.run([sys.executable, str(SCRIPT)], cwd=self.temp.name, env=env,
                                text=True, capture_output=True)
        self.assertNotEqual(denied.returncode, 0)
        self.assertEqual(self.path.read_bytes(), self.original)
        env["GITHUB_ACTIONS"] = "true"
        allowed = subprocess.run([sys.executable, str(SCRIPT)], cwd=self.temp.name, env=env,
                                 text=True, capture_output=True)
        self.assertEqual(allowed.returncode, 0, allowed.stderr)
        self.assertIn("T03 CI auxiliary ports isolated: database=54322 ephemeral=", allowed.stdout)
        self.assertNotEqual(self.path.read_bytes(), self.original)
        self.assertEqual(CONFIG.read_bytes(), self.original)


if __name__ == "__main__":
    unittest.main()
