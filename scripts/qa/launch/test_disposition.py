"""All identifiers, receipts and dates here are synthetic test inputs."""
import unittest
from scripts.qa.launch.check_disposition import STORES, digest, evaluate
from scripts.qa.launch.test_provider import data, sha

P, C, TODAY = 'a'*64, 'b'*64, '2026-12-22'


class Disposition(unittest.TestCase):
    def setUp(self):
        base = dict(source='managed_provider', scope='individual_record_active_project',
                    project=P, case=C, issued=TODAY, revision=sha)
        self.stores = {key:dict(state='disposed', expiry=TODAY,
                               restore_suppressed=True, denial_retested=True) for key in STORES}
        self.processors = dict(inventory='f'*64, applicable=['d'*64], confirmed=['d'*64])
        self.backup = dict(base, evidence='c'*64, items=self.stores)
        self.report = dict(backups=self.backup, processors=dict(base, evidence='e'*64, items=self.processors))

    def inventory(self):
        return dict(data, **{k:dict(kind=k, sha256=digest(v)) for k,v in self.report.items()})

    def gaps(self):
        return evaluate(self.inventory(), self.report, sha, P, C, TODAY)['disposition_gaps']

    def test_no_auto_acceptance(self):
        result = evaluate(self.inventory(), self.report, sha, P, C, TODAY)
        self.assertFalse(result['disposition_gaps'])
        self.assertFalse(result['disposition_verified'])
        self.assertFalse(result['connected_run_authorized'])
        self.assertEqual(result['verdict'], 'HOLD')

    def test_hashes_alone(self):
        self.assertEqual(len(evaluate(self.inventory(), {}, sha, P, C, TODAY)['disposition_gaps']), 3)

    def test_changed_after_binding(self):
        inv = self.inventory()
        self.backup['issued'] = '2026-12-21'
        self.assertIn('backups-missing-or-unbound',evaluate(inv,self.report,sha,P,C,TODAY)['disposition_gaps'])

    def test_project_deletion(self):
        self.backup['scope'] = 'project_termination'
        self.assertTrue(self.gaps())

    def test_public_faq(self):
        self.backup['source'] = 'public_faq'
        self.assertTrue(self.gaps())

    def test_wrong_case(self):
        self.backup['case'] = '0'*64
        self.assertTrue(self.gaps())

    def test_wrong_project(self):
        self.backup['project'] = '1'*64
        self.assertTrue(self.gaps())

    def test_future(self):
        self.backup['issued'] = '2027-01-01'
        self.assertTrue(self.gaps())

    def test_versions(self):
        del self.stores['storage_versions']
        self.assertTrue(self.gaps())

    def test_no_visible_backups(self):
        self.stores['database']['state'] = 'dashboard_empty'
        self.assertTrue(self.gaps())

    def test_unknown_expiry(self):
        self.stores['auth']['expiry'] = None
        self.assertTrue(self.gaps())

    def test_pending_expiry(self):
        self.stores['logs']['expiry'] = '2027-01-01'
        self.assertTrue(self.gaps())

    def test_restore(self):
        self.stores['recovery_copies']['restore_suppressed'] = False
        self.assertTrue(self.gaps())

    def test_retest(self):
        self.stores['database']['denial_retested'] = 1
        self.assertTrue(self.gaps())

    def test_unconfirmed(self):
        self.processors['confirmed'] = []
        self.assertTrue(self.gaps())

    def test_wrong_processor(self):
        self.processors['confirmed'] = ['e'*64]
        self.assertTrue(self.gaps())

    def test_duplicate(self):
        self.report['processors']['evidence'] = self.backup['evidence']
        self.assertTrue(self.gaps())

    def test_conflicting_no_copy(self):
        self.stores['database'].update(state='never_copied', expiry=None, restore_suppressed=False)
        self.assertTrue(self.gaps())

    def test_confirmed_no_copy_still_held(self):
        self.stores['database'] = dict(state='never_copied', expiry=None,
                                        restore_suppressed=None, denial_retested=None)
        self.assertFalse(self.gaps())
        self.assertFalse(evaluate(self.inventory(), self.report, sha, P, C, TODAY)['disposition_verified'])
