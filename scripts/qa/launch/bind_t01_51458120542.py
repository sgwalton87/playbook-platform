"""Bind the independent T01 verdict to the already checked hosted attempt. No dispatch."""
import json
import sqlite3
import subprocess
import sys
from pathlib import Path
import registry as r
import verify_t01_archive as v

RUN = '41bb00dcd0e322026e6221a4496efc8fd0726baf4b730a0654ce8a69b0bdd1a3'
PRIOR = '1ba950d330c4e71c30cac29cdc7e5904f1c9ab6b594839b909b42d0af819ad94'
TOKEN = 'review-6488265260'
URL = 'https://github.com/sgwalton87/playbook-platform/pull/559#pullrequestreview-6488265260'
BODY = "T01 — Independent Engineering Acceptance\n\nI have independently reviewed hosted run 51458120542, artifact 17715693356, harness c636eff2 and frozen candidate a66c3467.\n\nI accept the demonstrated environment isolation, original build-log validation, artifact identity reconciliation, nine guard checks, application rollback and disposable environment cleanup.\n\nVERDICT — T01 ACCEPTED FOR THE VERIFIED ISOLATED ENGINEERING SCOPE.\n\nProceed to T02 under the existing dependency and release controls. Production deployment, managed-provider certification and commercial activation remain separately governed."
require = v.require


def api(path):
    return json.loads(subprocess.check_output(['gh','api','repos/'+v.REPO+'/'+path],timeout=30))


def bind(db, verified, review, job, artifact):
    require(review['user']['login']=='PlaybookNoReply' and review['state']=='APPROVED'
            and review['html_url']==URL and review['body']==BODY
            and review['commit_id']=='3ebc445c31099b0d49c293896135c7d86c2a983b', 'review')
    require(job['id']==159016251254 and job['run_id']==51458120542 and job['run_attempt']==1
            and job['head_sha']==v.HARNESS and job['conclusion']=='success'
            and job['completed_at'] < review['submitted_at']
            and {7,8,9,10} <= {s['number'] for s in job['steps']}
            and all(s['conclusion']=='success' for s in job['steps']), 'job')
    require(verified['registry']==RUN and verified['observation']==PRIOR and
            verified['github_artifact']==artifact['id']==17715693356 and verified['guards']==9,'archive')
    with db:
        db.execute('begin immediate')
        require(not db.execute('select 1 from leases').fetchone(),'occupied')
        latest, raw = db.execute('select id,identity from runs order by rowid desc limit 1').fetchone()
        identity=json.loads(raw)
        require(latest==RUN==r.digest(identity),'changed registry')
        state,n,head,fp=db.execute("select status,attempt,receipt,fingerprint from cases where run=? and id='T01'",(RUN,)).fetchone()
        raw,prev=db.execute("select payload,prev from events where run=? and id='T01' and hash=?",(RUN,PRIOR)).fetchone()
        old=json.loads(raw)
        require(r.digest([old,prev])==PRIOR and n==1 and old['worker']!=review['user']['login']
                and old['blocker_id']=='T01-INDEPENDENT-REVIEW-51458120542'
                and fp==r.digest([RUN,r.CASES['T01']]), 'attempt')
        proof=old['observed']
        rec=proof['receipt']
        require(proof['cleanup'] is True and artifact['digest']=='sha256:'+proof['zip_sha256']
                and rec['evidence_hash']==verified['evidence_hash']
                and rec['artifact_identity_sha256']==verified['artifact_identity_sha256']
                and rec['artifact']==identity['artifact'] and rec['build_log_sha256']==identity['build_log_sha256']
                and rec['sha']==identity['sha']=='a66c3467ca1e346f2d0b27d6be4ed0a660c98ef1'
                and rec['resolved_target_sha256']==identity['approved_target_sha256']==v.TARGET,'binding')
        payload=dict(status='PASS',scope='isolated engineering only',reviewer=review['user']['login'],
                     review_link=URL,reviewed_at=review['submitted_at'],review_digest=r.digest(BODY),
                     run=RUN,sha=identity['sha'],attempt=n,attempt_id=old['attempt_id'],worker=old['worker'],
                     fingerprint=fp,evidence_hash=verified['evidence_hash'],observed=proof,
                     assertions=r.digest(r.CASES['T01']['expected_assertions']),verdict=BODY.splitlines()[6])
        key=r.digest([RUN,'T01',payload,PRIOR])
        if head==key:
            require(state=='PASS' and db.execute("select payload from events where hash=? and token=?",(key,TOKEN)).fetchone()==(json.dumps(payload),),'conflict')
            return key
        require(state=='BLOCKED' and head==PRIOR,'concurrent change')
        db.execute("insert into events values(?, 'T01', ?, ?, ?, ?)",(RUN,TOKEN,json.dumps(payload),PRIOR,key))
        require(db.execute("update cases set status='PASS',receipt=? where run=? and id='T01' and receipt=? and status='BLOCKED'",(key,RUN,PRIOR)).rowcount==1,'drift')
        return key


if __name__=='__main__':
    root=Path(sys.argv[1]).resolve()
    path=root/'run.sqlite'
    meta=root/'tour-db-40eb/checked-51458120542'
    review=api('pulls/559/reviews/6488265260')
    job=api('actions/jobs/159016251254')
    artifact=api('actions/artifacts/17715693356')
    hosted=api('actions/runs/51458120542')
    verified=v.verify_recorded(path,root/'t01-evidence-51458120542-1.zip',hosted,artifact)
    db=sqlite3.connect(path.as_uri()+'?mode=rw',uri=True)
    sim=sqlite3.connect(':memory:')
    db.backup(sim)
    for args in [(verified,dict(review,user={'login':'sgwalton87'}),job,artifact),
                 (verified,dict(review,body='Approved'),job,artifact),
                 (verified,review,dict(job,steps=[]),artifact),
                 (verified,review,job,dict(artifact,digest='wrong')),
                 (dict(verified,observation='wrong'),review,job,artifact)]:
        try:
            bind(sim,*args)
        except ValueError:
            continue
        raise RuntimeError('bad evidence accepted')
    args=(verified,review,job,artifact)
    key=bind(sim,*args)
    require(bind(sim,*args)==key,'duplicate')
    print('5 rejection cases and duplicate handling passed', key)
    if sys.argv[2:]==['--record']:
        print('Recorded independent verdict',bind(db,*args))
