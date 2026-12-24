"""Offline annex case graph and append-only receipt index. No application or provider client."""
import hashlib
import json
import re
import sqlite3
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
MANIFEST = json.loads((HERE/'manifest.json').read_text())
FIXTURES = json.loads((HERE/'fixtures.json').read_text())
OFF = 'EXCLUDED — OFF VERIFIED'
STALE = 'STALE — IMPACTED'
CASES = {c['case_id']: c for c in MANIFEST['cases']}


def digest(value):
    return hashlib.sha256(json.dumps(value, sort_keys=True, separators=(',', ':'),
                                     allow_nan=False).encode()).hexdigest()


def graph(commercial=False):
    edges = {}
    for key, case in CASES.items():
        required = case['dependencies'] + case['consume']
        if commercial:
            required += case.get('conditional_dependencies', {}).get('commercial', [])
        edges[key] = set(required)
    order = []
    while len(order) < len(edges):
        available = sorted(k for k, parents in edges.items() if k not in order and parents <= set(order))
        if not available:
            raise ValueError('cycle or missing case')
        order.extend(available)
    return {k: edges[k] for k in order}


def validate():
    if len(MANIFEST['cases']) != 32 or set(CASES) != {f'T{i:02}' for i in range(1,33)}:
        raise ValueError('case coverage')
    if sorted(m for c in CASES.values() for m in c['primary_missions']) != [f'M{i:02}' for i in range(1,44)]:
        raise ValueError('mission coverage')
    for key, c in CASES.items():
        if not c['procedure'] or not all(c['expected_assertions']) or not c['expected_assertions']:
            raise ValueError(key)
        if c['scope_class'] == 'C' and c['primary_missions']:
            raise ValueError('canon cannot be excluded')
        for path in c['evidence_hooks']:
            if not (HERE.parents[2]/path).is_file():
                raise ValueError(path)
    for commercial in (False, True):
        graph(commercial)


def impacted(direct, commercial=False):
    dirty = set(direct)
    if not dirty <= CASES.keys():
        raise ValueError('unmapped impact')
    for key, dependencies in graph(commercial).items():
        if dependencies & dirty:
            dirty.add(key)
    return dirty


def admission(key, state, scope):
    """Return the first hold. An empty result permits receipt review only."""
    if scope.get('isolated') is not True or scope.get('candidate_bound') is not True:
        return 'isolation'
    if key > 'T03' and not (scope.get('frozen') and scope.get('accepted') ==
                            {f'M{i:02}' for i in range(1,44)}):
        return 'mission-hold'
    if CASES[key]['scope_class'] == 'P' and key not in scope.get('approvals',set()):
        return 'approval'
    if key == 'T32' and (scope.get('decision') != 'AUTHORIZE LIMITED PILOT' or not scope.get('signed')):
        return 'release-hold'
    if key == 'T31' and scope.get('critical_open',True):
        return 'critical-hold'
    for prior in sorted(graph(scope.get('commercial',False))[key]):
        result = state.get(prior)
        if result == 'PASS':
            continue
        if (result == OFF and CASES[prior]['scope_class']=='C' and prior in scope.get('verified_off',set())
                and prior not in scope.get('promised',set()) and key == 'T31'):
            continue
        if key == 'T31' and prior == 'T22' and scope.get('pilot') is False and scope.get('scope_signed'):
            continue
        return prior
    return None


def changed_cases(paths, approved_mapping, commercial=False):
    """Explicit reviewed impact map. Unknown code changes stop automatic reuse."""
    direct=set()
    for path in paths:
        if path.startswith('docs/') and path.endswith('.md'):
            continue
        if path.startswith('supabase/migrations/'):
            direct.add('T03')
        elif path in approved_mapping and approved_mapping[path]:
            direct.update(approved_mapping[path])
        else:
            raise ValueError('unreviewed impact')
    return impacted(direct,commercial)


def retry(previous, request):
    """No automatic retries. Attempts after assertion failure require a new candidate."""
    if previous.get('triage') or previous['attempt'] != 1 or previous['status'] != 'FAIL':
        return False
    if previous['kind'] in ('network','environment'):
        return (request.get('verified_transient') is True and request.get('clean_restore') is True
                and previous['run'] == request['run'])
    return (previous['kind'] == 'assertion' and request.get('fix_verified') is True
            and request.get('fix_sha') == request['sha'] and request['sha'] != previous['sha']
            and previous['run'] != request['run'])


TARGET_DENIALS = ('unapproved_target', 'missing_config', 'production_identity')


def check_target_denials(receipt):
    """Index redacted dry-run evidence only. No target is contacted."""
    count = receipt.get('negative_checks')
    checks = receipt.get('target_denials')
    if (type(count) is not int or not isinstance(checks, dict) or count != len(checks)
            or not set(TARGET_DENIALS).issubset(checks)):
        raise ValueError('missing target denial evidence')
    seen = set()
    for check in checks.values():
        if not isinstance(check, dict) or set(check) != {'denied', 'writes', 'before', 'after', 'proof'}:
            raise ValueError('invalid target denial evidence')
        if (check['denied'] is not True or type(check['writes']) is not int or check['writes'] != 0
                or check['before'] != check['after']
                or any(not isinstance(v, str) or not re.fullmatch('[0-9a-f]{64}', v)
                       for v in (check['before'], check['proof']))
                or check['proof'] in seen):
            raise ValueError('unverified target denial')
        seen.add(check['proof'])


def check_build_isolation(identity, receipt, scope):
    """T01 review only. Never retain raw logs, provider URLs or public keys."""
    log = scope.get('build_log')
    if not isinstance(log, bytes) or not log.strip():
        raise ValueError('missing build log')
    expected = identity.get('build_log_sha256')
    if hashlib.sha256(log).hexdigest() != expected or receipt.get('build_log_sha256') != expected:
        raise ValueError('unbound build log')
    # A completed Next build can still embed the default public project.
    normalized = b' '.join(re.sub(rb'\x1b\[[0-9;]*m', b'', log).lower().split())
    if (b'using the canonical playbook os public project configuration' in normalized or
            b'playbook supabase public environment variables are missing' in normalized or
            receipt.get('using_canonical_fallback') is not False):
        raise ValueError('public configuration fallback or missing attestation')
    # Compare the independently approved target fingerprint with the observed
    # browser configuration. A clean log alone cannot establish isolation.
    target = identity.get('approved_target_sha256')
    if (not isinstance(target, str) or not re.fullmatch('[a-f0-9]{64}', target) or
            receipt.get('resolved_target_sha256') != target or
            scope.get('approved_target_sha256') != target):
        raise ValueError('unbound isolated target')


class Registry:
    def __init__(self, path, identity):
        validate()
        self.id = digest(identity)
        self.identity = identity
        self.db = sqlite3.connect(path, timeout=5, isolation_level='IMMEDIATE')
        self.db.executescript("""
        CREATE TABLE IF NOT EXISTS runs(id TEXT PRIMARY KEY, identity TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS cases(run TEXT, id TEXT, fingerprint TEXT, status TEXT,
            attempt INTEGER, receipt TEXT, PRIMARY KEY(run,id));
        CREATE TABLE IF NOT EXISTS events(run TEXT, id TEXT, token TEXT, payload TEXT,
            prev TEXT, hash TEXT PRIMARY KEY, UNIQUE(run,id,token));
        CREATE TABLE IF NOT EXISTS leases(lane TEXT PRIMARY KEY, run TEXT, id TEXT,
            worker TEXT, base TEXT, progress INTEGER, expiry INTEGER, UNIQUE(run,id));
        """)
        with self.db:
            self.db.execute('INSERT OR IGNORE INTO runs VALUES(?,?)',(self.id,json.dumps(identity)))
            for key, c in CASES.items():
                self.db.execute('INSERT OR IGNORE INTO cases VALUES(?,?,?,?,0,NULL)',
                                (self.id,key,digest([self.id,c]),'NOT RUN'))

            if any(v['fingerprint']!=digest([self.id,CASES[k]]) for k,v in self.snapshot().items()):
                raise ValueError('changed manifest requires impact review')

    def snapshot(self):
        return {k:dict(status=s,attempt=n,fingerprint=f,receipt=h)
                for k,s,n,f,h in self.db.execute('SELECT id,status,attempt,fingerprint,receipt FROM cases WHERE run=? ORDER BY id',(self.id,))}

    def claim(self, key, lane, worker, lease=120, transient=None):
        if lane not in ('builder','verifier') or not worker or not 0 < lease <= 2700:
            raise ValueError('invalid claim')
        now=int(time.time())
        with self.db:
            self.db.execute('BEGIN IMMEDIATE')
            row=self.snapshot()[key]
            if row['status']==STALE:
                return False
            if row['status'] != 'NOT RUN':
                if row['status'] != 'FAIL' or not transient:
                    return False
                prior=json.loads(self.db.execute('SELECT payload FROM events WHERE hash=?',(row['receipt'],)).fetchone()[0])
                if not retry(prior,transient) or transient['run']!=self.id:
                    return False
            if row['attempt']==0:
                last=self.db.execute('SELECT payload FROM events WHERE id=? AND run<>? ORDER BY rowid DESC LIMIT 1',
                                     (key,self.id)).fetchone()
                if last:
                    previous=json.loads(last[0])
                    if previous['status']=='FAIL' and (not transient or transient.get('run')!=self.id or
                       transient.get('sha')!=self.identity['sha'] or not retry(previous,transient)):
                        raise ValueError('prior failure requires verified repair or triage')
            held=self.db.execute('SELECT lane,run,id,worker,expiry FROM leases').fetchall()
            for prior,r,k,w,until in held:
                if until <= now:
                    # Worker loss never authorizes another dispatch.
                    raise ValueError('reconcile expired lease against immutable receipt')
                if (prior,r,k,w)==(lane,self.id,key,worker):
                    return False
                if prior==lane or k==key or w==worker or set(CASES[k]['fixture_ids']) & set(CASES[key]['fixture_ids']) or CASES[k]['risk']=='fresh-copy' or CASES[key]['risk']=='fresh-copy':
                    raise ValueError('lane or case already claimed')
            self.db.execute('INSERT INTO leases VALUES(?,?,?,?,?,?,?)',
                            (lane,self.id,key,worker,self.identity['sha'],now,now+lease))
        return True

    def record_blocker(self,key,worker,blocker,proof):
        """Register one preflight observation. Never synthesize completion from CI or a merge."""
        if key not in {'T01','T02','T03'} or not re.fullmatch('[A-Z0-9-]+',blocker):
            raise ValueError('not a preflight hold')
        with self.db:
            self.db.execute('BEGIN IMMEDIATE')
            row=self.snapshot()[key]
            token='preflight-'+digest([blocker,proof])
            old=self.db.execute('SELECT hash FROM events WHERE run=? AND id=? AND token=?',(self.id,key,token)).fetchone()
            if old:
                return old[0]
            now=int(time.time())
            if not self.db.execute('DELETE FROM leases WHERE run=? AND id=? AND worker=? AND expiry>?',
                                   (self.id,key,worker,now)).rowcount:
                raise ValueError('missing or expired claim')
            payload=dict(status='BLOCKED',blocker_id=blocker,observed=proof,time=now,
                         attempt_id=f'{self.id}/{key}/{row["attempt"]+1}',worker=worker)
            h=digest([payload,row['receipt']])
            self.db.execute('INSERT INTO events VALUES(?,?,?,?,?,?)',
                            (self.id,key,token,json.dumps(payload),row['receipt'],h))
            self.db.execute("UPDATE cases SET status='BLOCKED',attempt=attempt+1,receipt=? WHERE run=? AND id=?",
                            (h,self.id,key))
            return h

    def reconcile(self,key,token,receipt,scope):
        """Index a separately inspected, redacted result. No provider dispatch or verdict write."""
        with self.db:
            self.db.execute('BEGIN IMMEDIATE')
            row=self.snapshot()[key]
            old=self.db.execute('SELECT hash,payload FROM events WHERE run=? AND id=? AND token=?',
                                (self.id,key,token)).fetchone()
            if old:
                if json.loads(old[1])!=receipt:
                    raise ValueError('conflicting event')
                return old[0]
            state={k:v['status'] for k,v in self.snapshot().items()}
            if (not self.identity.get('artifact') or self.identity.get('environment') not in ('disposable','isolated-hosted')
                or scope.get('run')!=self.id or scope.get('commercial')!=self.identity.get('commercial',False)
                or not scope.get('verified_authority') or admission(key,state,scope)):
                raise ValueError('dependency or authority hold')
            status=receipt['status']
            if status not in ('FAIL','BLOCKED','PASS',OFF):
                raise ValueError('unknown disposition')
            if status==OFF and (CASES[key]['scope_class']!='C' or key in scope['promised']
                    or key not in scope['verified_off'] or not all(receipt.get(k) is True
                        for k in ('routes_off','writes_off','providers_off','sends_off'))):
                raise ValueError('exclusion not verified')
            if (receipt['run']!=self.id or receipt['sha']!=self.identity['sha'] or
                receipt['fingerprint']!=row['fingerprint'] or receipt['attempt']!=row['attempt']+1 or
                not re.fullmatch('[a-f0-9]{64}',receipt['evidence_hash']) or
                receipt['reviewer']==receipt['worker'] or not receipt['reviewer'] or not receipt['reviewed_at']):
                raise ValueError('wrong evidence binding')
            if status=='PASS' and key=='T01':
                check_build_isolation(self.identity, receipt, scope)
                check_target_denials(receipt)
            if status=='PASS' and key>'T03':
                # Bind each connected assertion to inspected evidence, including reused outputs.
                expected={digest([key,a]) for a in CASES[key]['expected_assertions']}
                evidence=receipt.get('assertion_evidence',{})
                if (self.identity['environment']!='isolated-hosted' or set(evidence)!=expected or
                        any(not re.fullmatch('[a-f0-9]{64}',v) for v in evidence.values()) or
                        not receipt.get('review_link') or not receipt.get('worker')):
                    raise ValueError('missing hosted assertion evidence')
            if status=='PASS' and key in ('T08','T13','T15'):
                if not receipt.get('clean_fixture_hash') or not receipt.get('cleanup_verified'):
                    raise ValueError('mutation isolation unproven')
            if status=='PASS' and (receipt.get('skipped')!=0 or receipt.get('failed')!=0 or
                receipt.get('assertions')!=digest(CASES[key]['expected_assertions']) or
                receipt.get('all_observed') is not True or not receipt.get('scope_verified')):
                raise ValueError('incomplete assertions')
            if row['attempt']:
                prev=json.loads(self.db.execute('SELECT payload FROM events WHERE hash=?',(row['receipt'],)).fetchone()[0])
                if not retry(prev,receipt):
                    raise ValueError('retry denied')
            if status=='PASS':
                sources=CASES[key]['consume']+CASES[key].get('conditional_dependencies',{}).get('commercial',[])*int(bool(scope.get('commercial')))
                for source in sources:
                    if key=='T31' and source=='T22' and not scope.get('pilot') and scope.get('scope_signed'):
                        continue
                    if not self.snapshot()[source]['receipt'] or receipt.get('inputs',{}).get(source)!=self.snapshot()[source]['receipt']:
                        raise ValueError('missing or stale upstream receipt')
                if receipt.get('negative_checks',0) and receipt.get('unchanged_after_denial') is not True:
                    raise ValueError('denial alone does not prove unchanged state')
            if key=='T31' and status=='PASS' and (not scope.get('scope_signed') or receipt.get('decision') not in ('HOLD','AUTHORIZE LIMITED PILOT')):
                raise ValueError('signed scope and release decision required')
            if key=='T32':
                decision=self.db.execute('SELECT payload FROM events WHERE hash=?',(self.snapshot()['T31']['receipt'],)).fetchone()
                if not decision or json.loads(decision[0]).get('decision')!='AUTHORIZE LIMITED PILOT':
                    raise ValueError('release decision is not an authorization')
            if status=='FAIL' and (receipt.get('kind') not in ('network','environment','assertion','authority','privacy',
                    'migration','cleanup','provider','approval','fixture','integrity') or not receipt.get('failure_signature')):
                raise ValueError('missing failure signature')
            now=int(time.time())
            if status=='FAIL' and receipt['attempt']==2 and receipt['failure_signature']==prev['failure_signature']:
                if not receipt.get('triage'):
                    raise ValueError('same failure repeated, require triage marker')
            if not self.db.execute("DELETE FROM leases WHERE run=? AND id=? AND worker=? AND expiry>?",
                                   (self.id,key,receipt['worker'],now)).rowcount:
                raise ValueError('no claim')
            h=digest([self.id,key,receipt,row['receipt']])
            self.db.execute('INSERT INTO events VALUES(?,?,?,?,?,?)',
                            (self.id,key,token,json.dumps(receipt),row['receipt'],h))
            self.db.execute('UPDATE cases SET status=?,attempt=attempt+1,receipt=? WHERE run=? AND id=?',
                            (status,h,self.id,key))
            return h

    def invalidate(self, direct, change):
        """Preserve historic receipts. An invalidated attempt must be replaced on a new run."""
        affected=impacted(direct,self.identity.get('commercial',False))
        with self.db:
            self.db.execute('BEGIN IMMEDIATE')
            rows=self.snapshot()
            for key in sorted(affected):
                old=rows[key]
                if self.db.execute('SELECT 1 FROM leases WHERE run=? AND id=?',(self.id,key)).fetchone():
                    raise ValueError('reconcile active work before invalidation')
                if old['status'] in ('NOT RUN',STALE):
                    continue
                token='impact-'+digest(change)
                payload=dict(status=STALE,change=digest(change),prior=old['receipt'])
                h=digest([self.id,key,payload])
                self.db.execute('INSERT INTO events VALUES(?,?,?,?,?,?)',
                                (self.id,key,token,json.dumps(payload),old['receipt'],h))
                self.db.execute('UPDATE cases SET status=?,receipt=? WHERE run=? AND id=?',
                                (STALE,h,self.id,key))
        return affected

    def recover(self,key,checked_hash,*,worker_stopped,no_side_effect):
        # A lost ACK or evidence of a write requires manual reconciliation.
        with self.db:
            self.db.execute('BEGIN IMMEDIATE')
            row=self.snapshot()[key]
            if not worker_stopped or not no_side_effect or row['receipt']!=checked_hash:
                raise ValueError('uncertain execution')
            return self.db.execute('DELETE FROM leases WHERE run=? AND id=? AND expiry<=?',
                                   (self.id,key,int(time.time()))).rowcount==1

    def next_review(self,scope):
        rows=self.snapshot()
        statuses={key:row['status'] for key,row in rows.items()}
        for key in graph(scope.get('commercial',False)):
            if statuses[key]=='NOT RUN' and not admission(key,statuses,scope):
                return key
        return None
