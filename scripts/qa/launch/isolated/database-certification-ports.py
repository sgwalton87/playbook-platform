"""Isolate auxiliary Supabase ports in the disposable database-certification checkout.

The SQL authorization/restore guards require the pinned localhost DB port 54322.
Never change it, touch another service, or use a hosted/database credential.
"""
from copy import deepcopy
from pathlib import Path
import errno
import os
import re
import socket
import tempfile
import tomllib

AUX = (
    ("db", "shadow_port", 54320),
    ("api", "port", 54321),
    ("studio", "port", 54323),
    ("local_smtp", "port", 54324),
    ("local_smtp", "smtp_port", 54325),
    ("local_smtp", "pop3_port", 54326),
)
DATABASE_PORT = 54322
CANDIDATE_RANGE = range(25420, 32000)


def prepare(path, ephemeral, candidates=CANDIDATE_RANGE):
    before = path.read_text()
    config = tomllib.loads(before)
    if config.get("project_id") != "playbook-platform-local" or config.get("db", {}).get("port") != DATABASE_PORT:
        raise ValueError("Unexpected disposable project or database port")
    for section, key, old in AUX:
        if config.get(section, {}).get(key) != old:
            raise ValueError(f"Unexpected local port: {section}.{key}")
    low, high = ephemeral
    if not 1 <= low <= high <= 65535:
        raise ValueError("Invalid runner ephemeral range")
    ports = iter(p for p in candidates if p in CANDIDATE_RANGE and not low <= p <= high)
    probes, selected = [], []
    modified, expected = before, deepcopy(config)
    try:
        # Refuse to touch any process already reserving the fixed SQL port.
        db_probe = socket.socket()
        probes.append(db_probe)
        try:
            db_probe.bind(("0.0.0.0", DATABASE_PORT))
        except OSError as exc:
            raise RuntimeError("Pinned disposable database port unavailable; no services changed") from exc
        for section, key, old in AUX:
            listener = socket.socket()
            probes.append(listener)
            for port in ports:
                try:
                    listener.bind(("0.0.0.0", port))
                    break
                except OSError as exc:
                    if exc.errno != errno.EADDRINUSE:
                        raise
            else:
                raise RuntimeError("No free non-ephemeral auxiliary Supabase ports")
            selected.append(port)
            modified, count = re.subn(rf"(?m)^{key} = {old}$", f"{key} = {port}", modified)
            if count != 1:
                raise ValueError(f"Unexpected port declaration: {section}.{key}")
            expected[section][key] = port
        if len(set(selected)) != len(AUX) or tomllib.loads(modified) != expected:
            raise ValueError("Unexpected disposable configuration change")
        # Apply the complete checked config only after every probe succeeded.
        with tempfile.NamedTemporaryFile(mode="w", dir=path.parent, delete=False) as out:
            tmp = Path(out.name)
            out.write(modified)
        try:
            os.chmod(tmp, path.stat().st_mode & 0o777)
            os.replace(tmp, path)
        finally:
            tmp.unlink(missing_ok=True)
        return selected
    finally:
        for probe in probes:
            probe.close()


if __name__ == "__main__":
    if os.environ.get("GITHUB_ACTIONS") != "true":
        raise SystemExit("Database certification port isolation is CI only")
    low, high = map(int, Path("/proc/sys/net/ipv4/ip_local_port_range").read_text().split())
    ports = prepare(Path("supabase/config.toml"), (low, high))
    print(f"T03 CI auxiliary ports isolated: database={DATABASE_PORT} ephemeral={low}-{high} auxiliary=" + ",".join(map(str, ports)))
