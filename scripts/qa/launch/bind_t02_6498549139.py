"""Index the existing T02 verdict once. No CI dispatch, new attempt or release."""
import json, sqlite3, subprocess, sys
from pathlib import Path
from registry import CASES, digest, admission

RUN = '663ce3f46b3c203279a2485c19c3fcc95110b559f17da32788a61a2f0d71ebbf'
SHA = '458ef1f357715bbda46d11549e49888b54ac6ce1'
PARENT = '17932e61dd8e8bd1cb40f7ca14e67214465a925b05438c8c86929485988647d2'
T01 = '3baae0eed91587574de01840474f138e0007b217fd032b7fb6f0c8f4d9132aaf'
TOKEN = 'review-6498549139'
REPO = 'sgwalton87/playbook-platform'
EXPECTED = "T02 — Independent Engineering Acceptance\n\nI reviewed runs 51557110002, 51558297660 and 51558891979 for candidate 458ef1f357715bbda46d11549e49888b54ac6ce1.\n\nI accept T02 for isolated CI and control verification only. All five required jobs succeeded, including the expected database failure diagnostic.\n\nNo credit is given for skipped steps, Scholar activation, role certification, T03 or release.\n\nProceed to T03 under the existing controls."
JOBS = [51557110002, 51558297660, 51558891979]

def require(ok, reason):
    if not ok:
        raise ValueError(reason)

def api(path):
    return json.loads(subprocess.check_output(['gh','api','repos/'+REPO+'/'+path], timeout=30))

def bind(db, review, jobs):
    with db:
        db.execute('BEGIN IMMEDIATE')
        require(not db.execute('select 1 from leases').fetchone(), 'active claims')
        ident=json.loads(db.execute('select identity from runs where id=?',(RUN,)).fetchone()[0])
        require(digest(ident)==RUN and ident['sha']==SHA and ident['environment']=='isolated-hosted','identity')
        state={k:s for k,s in db.execute('select id,status from cases where run=?',(RUN,))}
        require(not admission('T02',state,dict(isolated=True,candidate_bound=True)), 'dependency')
        up,prev=db.execute("select payload,prev from events where run=? and id='T01' and hash=?",(RUN,T01)).fetchone()
        up=json.loads(up)
        require(digest([RUN,'T01',up,prev])==T01 and up['status']=='PASS' and
                db.execute("select receipt from cases where run=? and id='T01'",(RUN,)).fetchone()==(T01,), 'T01')
        raw,prior=db.execute("select payload,prev from events where run=? and id='T02' and hash=?",(RUN,PARENT)).fetchone()
        original=json.loads(raw)
        require(digest([original,prior])==PARENT and original['status']=='BLOCKED' and
                original['blocker_id']=='T02-INDEPENDENT-REVIEW-51557110002' and
                original['attempt_id']==RUN+'/T02/1','original hold')
        proof=original['observed']
        report=proof['report']
        require(report['head']==SHA and proof['activation']=='BLOCKED' and proof['roleCertified'] is False,'scope')
        require(review['user']['login']=='PlaybookNoReply' and review['state']=='APPROVED' and
                review['body'].strip()==EXPECTED and review['submitted_at']=='2026-12-24T16:11:40Z' and
                review['commit_id']=='3ebc445c31099b0d49c293896135c7d86c2a983b' and
                review['html_url']=='https://github.com/'+REPO+'/pull/559#pullrequestreview-6498549139','review')
        known=report['jobs']
        require(len(known)==5 and len(jobs)==6 and set(jobs)=={v['url'] for v in known.values()}|set(report['skipped_duplicate']), 'job set')
        for name,item in known.items():
            j=jobs[item['url']]
            require(j['name']==name and j['head_sha']==SHA and j['run_attempt']==1 and j['conclusion']=='success'
                    and item['attempt']==1 and not item['missing'] and not item['blockers'] and j['steps'],name)
            excluded=item.get('legacy_only_excluded',[])
            require([s['name'] for s in j['steps'] if s['conclusion']=='skipped']==excluded and
                    all(s['conclusion'] in ('success','skipped') for s in j['steps']), 'steps')
            if name=='certify-local-database':
                require(item['canary'] and item['checkout_matches'] and len(excluded)==4,'diagnostic')
            else:
                require(item['checkout']==SHA and not item['incomplete'] and item['result']=='success', 'checkout')
        require(jobs[report['skipped_duplicate'][0]]['conclusion']=='skipped','duplicate')
        status,attempt,head,fp=db.execute("select status,attempt,receipt,fingerprint from cases where run=? and id='T02'",(RUN,)).fetchone()
        require(fp==digest([RUN,CASES['T02']]) and attempt==1,'manifest or attempt')
        receipt=dict(status='PASS',scope='isolated CI and control verification only',
                     reviewer=review['user']['login'],review_link=review['html_url'],reviewed_at=review['submitted_at'],
                     review_digest=digest(EXPECTED),run=RUN,sha=SHA,attempt=1,attempt_id=original['attempt_id'],
                     worker=original['worker'],fingerprint=fp,evidence_hash=proof['evidence_sha256'],
                     observed=proof,assertions=digest(CASES['T02']['expected_assertions']),
                     inputs={'T01':T01},verdict=EXPECTED,required_jobs=5,excluded_duplicate=1,excluded_legacy_steps=4)
        h=digest([RUN,'T02',receipt,PARENT])
        old=db.execute("select hash,payload from events where run=? and id='T02' and token=?",(RUN,TOKEN)).fetchone()
        if old:
            require(old[0]==head==h and status=='PASS' and json.loads(old[1])==receipt,'conflict')
            return h
        require(status=='BLOCKED' and head==PARENT,'state drift')
        db.execute("insert into events values(?,?,?,?,?,?)",(RUN,'T02',TOKEN,json.dumps(receipt),PARENT,h))
        require(db.execute("update cases set status='PASS',receipt=? where run=? and id='T02' and receipt=? and status='BLOCKED'",(h,RUN,PARENT)).rowcount==1,'stale')
        return h

if __name__=='__main__':
    review=api('pulls/559/reviews/6498549139')
    jobs={j['html_url']:j for rid in JOBS for j in api(f'actions/runs/{rid}/jobs')['jobs']}
    db=sqlite3.connect(Path(sys.argv[1]).resolve().as_uri()+'?mode=rw',uri=True)
    scratch=sqlite3.connect(':memory:')
    db.backup(scratch)
    for r,j in [({**review,'user':{'login':'sgwalton87'}},jobs),({**review,'body':'APPROVED'},jobs),
                (review,{}),(review,{k:{**v,'head_sha':'wrong'} for k,v in jobs.items()}),
                (review,{k:{**v,'conclusion':'skipped'} for k,v in jobs.items()})]:
        try:
            bind(scratch,r,j)
        except ValueError:
            continue
        raise RuntimeError('invalid verdict or evidence accepted')
    h=bind(scratch,review,jobs)
    require(bind(scratch,review,jobs)==h,'replay')
    print('five negative controls and replay passed',h)
    if sys.argv[2:]==['--record']:
        print('recorded',bind(db,review,jobs))
