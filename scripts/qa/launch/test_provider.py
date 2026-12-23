import json,unittest
from pathlib import Path
from scripts.qa.launch.provider_preflight import check,unique
data=json.loads(Path(__file__).with_name("observed.json").read_text())
sha=data["revision"]
def receipt(kind,n=1): return {"kind":kind,"sha256":format(n,'064x')}
class Test(unittest.TestCase):
    def reject(self,**kw):
        with self.assertRaises(ValueError):check(dict(data,**kw),sha)
    def test_free(self): self.assertTrue(check(data,sha)["free_slots_occupied"])
    def test_stale(self): self.reject(revision='a'*40)
    def test_raw(self): self.reject(email="synthetic@example.invalid")
    def test_local(self): self.reject(revocation="self-hosted")
    def test_paid(self): self.reject(additional_cost_cents=1)
    def test_false_cost(self): self.reject(additional_cost_cents=False)
    def test_wrong(self): self.reject(recovery=receipt("processors"))
    def test_duplicate(self): self.reject(recovery=receipt("recovery"),backups=receipt("backups"))
    def test_dup_field(self):
        with self.assertRaises(ValueError):json.loads('{"plan":"free","plan":"unknown"}',object_pairs_hook=unique)
    def test_held(self):
        x=dict(data,**{k:receipt(k,i) for i,k in enumerate(data,1) if data[k] is None})
        self.assertFalse(check(x,sha)["connected_run_authorized"])
        self.assertEqual(check(x,sha)["verdict"],"HOLD")
    def test_separate(self):
        x=check(dict(data,backups=receipt("backups")),sha)["missing_managed_evidence"]
        self.assertEqual(x["M09"],["processors"])
        self.assertIn("revocation",x["M01"])
if __name__=="__main__":unittest.main()
