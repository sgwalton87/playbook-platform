"""Offline guard receipt contract. Never invoke stack startup or a hosted job."""
import json
import os
from pathlib import Path
import subprocess
import tempfile

root = Path(__file__).resolve().parents[2]
script = (root / "scripts/qa/t01-isolated.sh").read_text()
block = script.split("node --input-type=module <<'NODE'\n", 1)[1].split("\nNODE\n", 1)[0]
helper = "tests/acceptance/helpers/assertLocalSyntheticAuthTarget.mjs"
with tempfile.TemporaryDirectory() as folder:
    dest = Path(folder) / "candidate" / helper
    dest.parent.mkdir(parents=True)
    candidate = "a66c3467ca1e346f2d0b27d6be4ed0a660c98ef1"
    dest.write_bytes(subprocess.check_output(["git","show",candidate+":"+helper],cwd=root))
    receipt = Path(folder) / "t01-denials.json"
    env = dict(PATH=os.environ["PATH"], CANDIDATE=candidate, GITHUB_SHA="a"*40,
               GITHUB_RUN_ID="123", GITHUB_RUN_ATTEMPT="1", RUNNER_TEMP=folder)
    def run():
        return subprocess.run(["node","--input-type=module"],input=block,text=True,
                              cwd=folder,env=env,capture_output=True)
    result = run()
    assert result.returncode == 0, result.stderr
    original = receipt.read_text()
    data = json.loads(original)
    assert data["candidate"] == candidate and data["harness"] == env["GITHUB_SHA"]
    assert data["run"] == "123" and data["attempt"] == 1
    assert not any(x in original for x in ("http", "127.0.0.1", "SUPABASE", "playbookseriesinc"))
    checks = data["target_denials"]
    assert len(checks) == data["negative_checks"] == 9
    assert {"missing_config","unapproved_target","production_identity"} <= checks.keys()
    assert len({x["proof"] for x in checks.values()}) == 9
    assert all(x["denied"] and x["writes"] == 0 and x["before"] == x["after"] for x in checks.values())
    assert run().returncode != 0 and receipt.read_text() == original
    receipt.unlink()
    for body in ["", "throw new Error('unrelated failure')"]:
        dest.write_text("export function assertLocalSyntheticAuthTarget() {" + body + "}")
        assert run().returncode != 0 and not receipt.exists()
    print("PASS nine distinct denials, redaction, overwrite refusal and invalid guard controls")
