import unittest
from check_hooks import compare, tree

class TestPaths(unittest.TestCase):
    def setUp(self):
        self.cases=[dict(case_id="T%02d"%i,evidence_hooks=["common","lost"]) for i in range(1,33)]

    def test_shared_path_and_drift(self):
        r=compare(self.cases,{},{"common":"a"},{"common":"b","lost":"z"})
        self.assertEqual((r["prior_missing"],r["missing"],r["changed"]),(2,1,1))
        self.assertEqual(len(r["blocked_cases"]),32)
        self.assertEqual(r["paths"][1]["state"],"absent-candidate")

    def test_no_false_match_when_both_missing(self):
        r=compare(self.cases,{},{"common":"a"},{})
        self.assertEqual([x["state"] for x in r["paths"]],["candidate-only","absent-both"])

    def test_reject_partial_manifest_and_moving_ref(self):
        with self.assertRaises(ValueError):
            compare(self.cases[:-1],{},{},{})
        with self.assertRaises(ValueError):
            tree("main")
