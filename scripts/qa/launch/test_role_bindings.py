"""Run with python3 -B scripts/qa/launch/test_role_bindings.py from the QA annex."""
import json
import unittest
import check_role_bindings as audit


class RoleBindings(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.files, cls.src = audit.sources("a66c3467ca1e346f2d0b27d6be4ed0a660c98ef1")
        cls.manifest = json.loads((audit.HERE/"manifest.json").read_text())

    def reject(self, path, original, changed):
        self.assertIn(original, self.src[path])
        src = dict(self.src)
        src[path] = src[path].replace(original, changed)
        with self.assertRaises(ValueError):
            audit.bind(self.files, src, self.manifest)

    def test_no_receipts_or_false_equivalence(self):
        rows = audit.bind(self.files, self.src, self.manifest)
        self.assertEqual(len(rows), 32)
        self.assertEqual(len({r["role"] for r in rows}), 17)
        self.assertEqual(sum(r["journey"].startswith("ONBOARDING-") for r in rows), 15)
        self.assertEqual({r["role"] for r in rows if r["historical_route"] and
                          r["historical_route"] != r["route"]}, set(audit.OLD))
        self.assertEqual({r["role"] for r in rows if audit.ACTIVATION in r["references"]},
                         {"family", "brand-partner"})
        self.assertEqual({r["role"] for r in rows if audit.SIGNUP not in r["references"]},
                         {"founder", "admin"})
        self.assertTrue(all(r["status"] == "HOLD" and not r["legacy_present"] for r in rows))

    def test_role_fallback_rejected(self):
        for route, old in [("/counselor-os", "/educator-os"), ("/coach-os", "/educator-os"),
                           ("/admissions-os", "/university-os"), ("/recruiting-os", "/university-os"),
                           ("/community-partner-os", "/pending"), ("/transition-youth-os", "/dashboard")]:
            with self.subTest(route=route):
                self.reject(audit.NAV, route, old)

    def test_missing_page(self):
        with self.assertRaises(ValueError):
            audit.bind(self.files - {"app/recruiting-os/page.tsx"}, self.src, self.manifest)

    def test_missing_dashboard_section(self):
        self.reject("lib/office/sections.ts", 'id:"reports"', 'id:"overview"')

    def test_duplicate_history(self):
        self.reject(audit.HISTORY, '"OS-MENTOR"', '"OS-SCHOLAR"')

    def test_missing_full_field_binding(self):
        self.reject(audit.CI, 'PBOS_QA_FULL_ONBOARDING: "YES"', 'PBOS_QA_FULL_ONBOARDING: "NO"')

    def test_partial_role_loop(self):
        self.reject(audit.SIGNUP, "for (const role of roles)", "for (const role of roles.slice(1))")

    def test_case_order(self):
        manifest = json.loads(json.dumps(self.manifest))
        next(c for c in manifest["cases"] if c["case_id"] == "T05")["dependencies"] = []
        with self.assertRaises(ValueError):
            audit.bind(self.files, self.src, manifest)

    def test_short_revision(self):
        with self.assertRaises(ValueError):
            audit.sources("a66c3467")


if __name__ == "__main__":
    unittest.main()
