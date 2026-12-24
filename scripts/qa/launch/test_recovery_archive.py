import unittest
from check_recovery_archive import BASE, REQUIRED, audit, summarize


class RecoveryArchive(unittest.TestCase):
    def setUp(self):
        steps = {k: dict(status='PASS') for k in (*REQUIRED, *map(str, range(8)))}
        steps['activation'] = dict(status='BLOCKED')
        self.report = dict(commit=BASE, environment='disposable-localhost', roleCertified=False,
                           schema='pbos.trusted-local-scholar.v1', steps=steps)

    def test_hold_even_when_recovery_passes(self):
        self.assertEqual(summarize(self.report)['gate'], 'HOLD')

    def test_wrong_scope(self):
        for change in (dict(commit='other'), dict(environment='production'), dict(roleCertified=True)):
            with self.assertRaises(ValueError):
                summarize(dict(self.report, **change))

    def test_missing_mail_cannot_be_replaced_by_another_pass(self):
        steps = self.report['steps']
        steps['other'] = steps.pop('recovery-mail')
        with self.assertRaises(ValueError):
            summarize(self.report)

    def test_unpinned_bytes(self):
        with self.assertRaisesRegex(ValueError, 'archive mismatch'):
            audit(b'unrelated')
