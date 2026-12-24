import hashlib
import tempfile
import unittest
from pathlib import Path
from registry import TARGET_DENIALS, CASES, FIXTURES, OFF, STALE, Registry, changed_cases, admission, digest, graph, impacted, retry, validate


class Checks(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.file=Path(self.tmp.name)/'fixture.db'
        self.log=b'fixture build complete'
        self.target=digest('synthetic isolated browser target')
        self.identity=dict(build_log_sha256=hashlib.sha256(self.log).hexdigest(),
                           approved_target_sha256=self.target,sha='a'*40,artifact='fixture',environment='disposable',commercial=False)
        self.r=Registry(self.file,self.identity)
        self.addCleanup(self.r.db.close)
        self.scope=dict(build_log=self.log,approved_target_sha256=self.target,run=self.r.id,isolated=True,candidate_bound=True,verified_authority=True,
                        accepted={f'M{i:02}' for i in range(1,44)},frozen=True,commercial=False,
                        critical_open=False,approvals={'T31','T32'},pilot=True)
        denials={name:dict(denied=True,writes=0,before=digest('before'),after=digest('before'),
                           proof=digest(name)) for name in TARGET_DENIALS}
        self.proof=dict(negative_checks=len(denials),target_denials=denials,unchanged_after_denial=True,
                        build_log_sha256=self.identity['build_log_sha256'],
                        resolved_target_sha256=self.target,using_canonical_fallback=False,
                        run=self.r.id,sha=self.identity['sha'],fingerprint=self.r.snapshot()['T01']['fingerprint'],
                        attempt=1,status='PASS',worker='builder',reviewer='other',reviewed_at='fixture-clock',
                        evidence_hash='b'*64,scope_verified=True,skipped=0,failed=0,all_observed=True,
                        assertions=digest(CASES['T01']['expected_assertions']))

    def test_isolation_proof_required_before_indexing(self):
        self.r.claim('T01','builder','builder')
        for scope, proof in [
            ({'build_log':None},{}), ({'build_log':b'changed'},{}),
            ({},{'build_log_sha256':'a'*64}), ({},{'using_canonical_fallback':True}),
            ({},{'using_canonical_fallback':None}), ({},{'using_canonical_fallback':0}),
            ({},{'resolved_target_sha256':'a'*64}), ({'approved_target_sha256':'b'*64},{}),
        ]:
            with self.subTest(fields=list(scope)+list(proof)), self.assertRaises(ValueError):
                self.r.reconcile('T01','test',dict(self.proof,**proof),dict(self.scope,**scope))
        self.assertEqual(self.r.snapshot()['T01']['attempt'],0)
        self.assertEqual(self.r.db.execute('SELECT count(*) FROM events').fetchone()[0],0)
        self.r.reconcile('T01','test',self.proof,self.scope)
        payload=self.r.db.execute('SELECT payload FROM events').fetchone()[0]
        self.assertNotIn(self.log.decode(),payload)

    def test_pinned_build_with_fallback_cannot_pass(self):
        for log in (b'Playbook Supabase public environment variables are missing',
                    b'Compiled successfully\nUsing the canonical \x1b[33mPlaybook OS\npublic project configuration.'):
            pin=hashlib.sha256(log).hexdigest()
            candidate=Registry(self.file,dict(self.identity,build_log_sha256=pin))
            self.addCleanup(candidate.db.close)
            self.assertTrue(candidate.claim('T01','builder','builder'))
            proof=dict(self.proof,run=candidate.id,build_log_sha256=pin,
                       fingerprint=candidate.snapshot()['T01']['fingerprint'])
            with self.assertRaisesRegex(ValueError,'fallback'):
                candidate.reconcile('T01','test',proof,dict(self.scope,run=candidate.id,build_log=log))
            self.assertEqual(candidate.snapshot()['T01']['attempt'],0)
            candidate.record_blocker('T01','builder','ISOLATION',{})

    def test_require_all_target_denials(self):
        self.r.claim('T01','builder','builder')
        for key in TARGET_DENIALS:
            checks=self.proof['target_denials'].copy()
            del checks[key]
            with self.assertRaisesRegex(ValueError,'missing target'):
                self.r.reconcile('T01','omit',dict(self.proof,target_denials=checks,
                                 negative_checks=len(checks)),self.scope)
        for count in (None,0,True,3.0):
            with self.assertRaisesRegex(ValueError,'missing target'):
                self.r.reconcile('T01','count',dict(self.proof,negative_checks=count),self.scope)
        self.assertEqual(self.r.snapshot()['T01']['attempt'],0)

    def test_denied_target_must_leave_state_unchanged(self):
        self.r.claim('T01','builder','builder')
        for change in (dict(writes=1),dict(writes=False),dict(denied=1),dict(after=digest('changed')),
                       dict(proof=digest('missing_config')),dict(proof=''),dict(raw='forbidden')):
            checks=self.proof['target_denials'].copy()
            checks['production_identity']=dict(checks['production_identity'],**change)
            with self.assertRaisesRegex(ValueError,'target denial'):
                self.r.reconcile('T01','invalid',dict(self.proof,target_denials=checks),self.scope)
        with self.assertRaisesRegex(ValueError,'unchanged'):
            self.r.reconcile('T01','text',dict(self.proof,unchanged_after_denial='false'),self.scope)
        self.assertEqual(self.r.db.execute('SELECT count(*) FROM events').fetchone()[0],0)

    def test_graph(self):
        validate()
        self.assertEqual(len(graph()),32)
        self.assertNotIn('T29',graph()['T22'])
        self.assertIn('T30',graph(True)['T22'])
        self.assertTrue({'T08','T09','T14','T16','T17'}<=graph()['T18'])
        self.assertEqual(len(graph()['T21']),19)

    def test_resume_and_duplicate_event(self):
        self.assertTrue(self.r.claim('T01','builder','builder'))
        other=Registry(self.file,self.identity)
        self.addCleanup(other.db.close)
        self.assertFalse(other.claim('T01','builder','builder'))
        receipt=self.r.reconcile('T01','delivery',self.proof,self.scope)
        self.assertEqual(receipt,other.reconcile('T01','delivery',self.proof,self.scope))
        self.assertEqual(other.next_review(self.scope),'T02')
        self.assertEqual(other.db.execute('select count(*) from events').fetchone()[0],1)
        with self.assertRaises(ValueError):
            other.reconcile('T01','delivery',dict(self.proof,status='FAIL'),self.scope)

    def test_lost_worker(self):
        self.r.claim('T08','builder','worker')
        with self.assertRaises(ValueError):
            self.r.claim('T13','verifier','reader')
        with self.r.db:  # Simulate a committed expiry before coordinator takeover.
            self.r.db.execute('UPDATE leases SET expiry=0')
        with self.assertRaises(ValueError):
            self.r.recover('T08',None,worker_stopped=True,no_side_effect=False)
        self.assertTrue(self.r.recover('T08',None,worker_stopped=True,no_side_effect=True))

    def test_holds_and_exclusion(self):
        state={k:'PASS' for k in CASES}
        self.assertEqual(admission('T32',state,self.scope),'release-hold')
        self.assertEqual(admission('T04',state,dict(self.scope,accepted=set())),'mission-hold')
        self.assertEqual(admission('T31',state,dict(self.scope,critical_open=True)),'critical-hold')
        state['T26']=OFF
        self.assertEqual(admission('T31',state,self.scope),'T26')
        self.assertIsNone(admission('T31',state,dict(self.scope,verified_off={'T26'})))
        self.assertEqual(admission('T31',state,dict(self.scope,verified_off={'T26'},promised={'T26'})),'T26')

    def test_policy(self):
        prior=dict(status='FAIL',run='r',sha='a',kind='network',attempt=1)
        request=dict(run='r',sha='a',verified_transient=True,clean_restore=True)
        self.assertTrue(retry(prior,request))
        self.assertFalse(retry(dict(prior,attempt=2),request))
        for kind in ('privacy','migration','assertion','cleanup','authority','provider'):
            self.assertFalse(retry(dict(prior,kind=kind),request))
        self.assertTrue(retry(dict(prior,kind='assertion'),dict(run='s',sha='b',fix_sha='b',fix_verified=True)))

    def test_stale_and_skip(self):
        self.r.claim('T01','builder','builder')
        for change in (dict(skipped=1),dict(sha='other'),dict(reviewer='builder'),dict(negative_checks=1)):
            with self.assertRaises(ValueError):
                self.r.reconcile('T01','a',dict(self.proof,**change),self.scope)
        self.r.reconcile('T01','b',self.proof,self.scope)
        self.r.invalidate({'T01'},'auth')
        self.assertEqual(self.r.snapshot()['T01']['status'],STALE)
        self.assertFalse(impacted([]))
        self.assertIn('T18',impacted(['T08']))
        self.assertNotIn('T04',impacted(['T08']))

    def test_retry_ceiling(self):
        self.r.claim('T01','builder','builder')
        fail=dict(self.proof,status='FAIL',kind='network',failure_signature='socket')
        self.r.reconcile('T01','initial',fail,self.scope)
        self.assertFalse(self.r.claim('T01','builder','builder'))
        again=dict(fail,attempt=2,triage=True,verified_transient=True,clean_restore=True)
        self.assertTrue(self.r.claim('T01','builder','builder',transient=again))
        self.r.reconcile('T01','retry',again,self.scope)
        self.assertFalse(self.r.claim('T01','builder','builder',transient=again))
        self.assertEqual(self.r.snapshot()['T01']['attempt'],2)

    def test_hold_cannot_convert_to_pass(self):
        self.r.claim('T01','builder','builder')
        first=self.r.record_blocker('T01','builder','ISOLATION',{})
        self.assertEqual(first,self.r.record_blocker('T01','builder','ISOLATION',{}))
        self.assertFalse(self.r.claim('T01','builder','builder'))
        self.assertIsNone(self.r.next_review(self.scope))

    def test_changed_fix_and_impact(self):
        self.assertFalse(changed_cases(['docs/history.md'],{}))
        self.assertNotIn('T01',changed_cases(['supabase/migrations/example.sql'],{}))
        with self.assertRaises(ValueError):
            changed_cases(['unknown.ts'],{})
        self.r.claim('T01','builder','builder')
        self.r.reconcile('T01','fail',dict(self.proof,status='FAIL',kind='assertion',failure_signature='a'),self.scope)
        other=Registry(self.file,dict(self.identity,sha='c'*40))
        self.addCleanup(other.db.close)
        with self.assertRaises(ValueError):
            other.claim('T01','builder','builder')
        self.assertTrue(other.claim('T01','builder','builder',transient=dict(run=other.id,sha='c'*40,
                         fix_sha='c'*40,fix_verified=True)))

    def test_active_impact_preserves_claim(self):
        self.r.claim('T01','builder','builder')
        with self.assertRaises(ValueError):
            self.r.invalidate({'T01'},'auth')
        self.assertFalse(self.r.claim('T01','builder','builder'))

    def test_connected_requires_per_assertion_proof(self):
        candidate=Registry(self.file,dict(self.identity,environment='isolated-hosted'))
        self.addCleanup(candidate.db.close)
        scope=dict(self.scope,run=candidate.id)
        for key in ('T01','T02','T03','T04'):
            candidate.claim(key,'builder','builder')
            proof=dict(self.proof,run=candidate.id,fingerprint=candidate.snapshot()[key]['fingerprint'],
                       assertions=digest(CASES[key]['expected_assertions']))
            if key=='T04':
                with self.assertRaisesRegex(ValueError,'hosted assertion evidence'):
                    candidate.reconcile(key,key,proof,scope)
                proof.update(review_link='fixture',assertion_evidence={
                    digest([key,a]):digest(a) for a in CASES[key]['expected_assertions']})
            candidate.reconcile(key,key,proof,scope)

    def test_known_answers(self):
        f=FIXTURES
        self.assertEqual(len({x['id'] for x in f['credentials']}),2)
        self.assertEqual(len({x['title'] for x in f['credentials']}),1)
        b=f['budget']
        self.assertEqual((b['income']-b['expenses'],b['before']-b['additional']),(600,350))
        s=f['survey']
        self.assertEqual((s['matched'],s['baseline'],s['invited'],s['invited']-s['baseline']),(6,8,10,2))


if __name__=='__main__':
    unittest.main()
