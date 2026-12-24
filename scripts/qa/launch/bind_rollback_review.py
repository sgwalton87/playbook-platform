"""Index the scoped review for the December 23 rehearsal. Never dispatch or advance a gate."""
import json
import sqlite3
import subprocess
from pathlib import Path
from registry import digest

RUN = 'abe83b1cfa478e55cc3c08a63cd0caf767c89e1c02a1e09397810290acbaf40d'
PARENT = 'cea99dd39e4b662a89a834d66887c6ecca4df1c73b1b80026a0e02456d6ce28b'
REPO = 'sgwalton87/playbook-platform'
WEB = 'https://github.com/' + REPO
TOKEN = 'rollback-review-6485986470'


def require(ok, reason):
    if not ok:
        raise ValueError(reason)


def bind(db, review, job, log):
    with db:
        db.execute('BEGIN IMMEDIATE')
        require(not db.execute('SELECT 1 FROM leases').fetchone(), 'active worker')
        identity = json.loads(db.execute('SELECT identity FROM runs WHERE id=?', (RUN,)).fetchone()[0])
        require(digest(identity) == RUN, 'identity drift')
        state, attempt, head = db.execute("SELECT status,attempt,receipt FROM cases WHERE run=? AND id='T01'", (RUN,)).fetchone()
        require((state, attempt) == ('BLOCKED', 1), 'changed disposition')
        parent, prev = db.execute("SELECT payload,prev FROM events WHERE run=? AND id='T01' AND hash=?", (RUN, PARENT)).fetchone()
        parent = json.loads(parent)
        require(digest([parent, prev]) == PARENT, 'invalid prior receipt')
        proof = parent['observed']
        require(review['html_url'] == WEB + '/pull/559#pullrequestreview-6485986470'
                and review['user']['login'] == 'PlaybookNoReply' and review['state'] == 'COMMENTED'
                and review['commit_id'] == identity['previous'], 'review metadata')
        require(all(value in review['body'] for value in
                    [identity['sha'], identity['previous'], identity['harness'], proof['job'],
                     'VERDICT — ACCEPTED FOR SCOPED HOSTED APPLICATION ISOLATION AND ROLLBACK.']),
                'scope mismatch')
        require(job['html_url'] == proof['job'] and job['head_sha'] == identity['harness']
                and job['run_attempt'] == 1 and job['conclusion'] == 'success'
                and any(s['name'] == 'Destroy disposable services' and s['conclusion'] == 'success'
                        for s in job['steps']), 'job or cleanup')
        markers = []
        for role in ['previous', 'candidate'] * 2:
            rev = identity['sha' if role == 'candidate' else 'previous']
            markers += ['Verified restored ' + role + ' ' + proof[role + '_build'],
                        'PASS served ' + role + ' ' + rev + ' with login and anonymous export denial']
        actual = [line.split(' ', 1)[1].strip() for line in log.splitlines()
                  if 'Verified restored ' in line or 'PASS served ' in line]
        require(actual == markers and 'PASS application rollback and return on fixed disposable schema.' in log,
                'incomplete rollback')
        payload = dict(status='BLOCKED', blocker_id='T01-ARTIFACT-TARGET-AND-DENIAL-BINDING',
                       observed=proof, review=review['html_url'], reviewer=review['user']['login'],
                       reviewed_at=review['submitted_at'], scope='fixed-schema hosted application rollback',
                       environment=identity['environment'], attempt_id=parent['attempt_id'],
                       verdict='SCOPED ACCEPTANCE', marker_digest=digest(markers))
        h = digest([RUN, 'T01', payload, PARENT])
        if head == h:
            require(db.execute('SELECT payload FROM events WHERE hash=? AND token=?', (h,TOKEN)).fetchone()
                    == (json.dumps(payload),), 'receipt conflict')
            return h
        require(head == PARENT, 'concurrent update')
        db.execute("INSERT INTO events VALUES(?, 'T01', ?, ?, ?, ?)",
                   (RUN, TOKEN, json.dumps(payload), PARENT, h))
        db.execute("UPDATE cases SET receipt=? WHERE run=? AND id='T01' AND receipt=?", (h, RUN, PARENT))
        return h


def api(path):
    return subprocess.check_output(['gh','api','repos/' + REPO + '/' + path], text=True, timeout=45)


if __name__ == '__main__':
    import sys
    review = json.loads(api('pulls/559/reviews/6485986470'))
    job = json.loads(api('actions/jobs/158873570287'))
    log = api('actions/jobs/158873570287/logs')
    source = Path(sys.argv[1]).resolve().as_uri()
    db = sqlite3.connect(source + '?mode=rw', uri=True)
    scratch = sqlite3.connect(':memory:')
    db.backup(scratch)
    for bad_review, bad_job, bad_log in [
            ({**review, 'user': {'login': 'sgwalton87'}}, job, log),
            (review, {**job, 'steps': []}, log),
            (review, job, log.replace('Verified restored previous', 'missing')),
            (review, {**job, 'head_sha': 'wrong'}, log)]:
        try:
            bind(scratch, bad_review, bad_job, bad_log)
        except ValueError:
            continue
        raise RuntimeError('invalid evidence accepted')
    h = bind(scratch, review, job, log)
    require(bind(scratch, review, job, log) == h, 'duplicate handling')
    print('4 negative checks and duplicate handling passed', h)
    if sys.argv[2:] == ['--record']:
        print(bind(db, review, job, log))
