"""Record offline T01–T03 observations only. Never starts the connected suite."""
import json
import os
import subprocess
import sys
from pathlib import Path
from registry import check_target_denials, CASES, FIXTURES, MANIFEST, Registry, digest, graph


def command(*argv):
    return subprocess.check_output(argv,text=True,timeout=120,env={'PATH':os.environ['PATH'],'HOME':os.environ['HOME']}).strip()


def prepare(folder):
    def load(name):
        return json.loads((folder/(name+'.json')).read_text())
    source=load('observation')
    base=source['sha']
    if not (len(base)==40 and base.isalnum() and command('git','rev-parse',base)==base):
        raise ValueError('expected full git SHA')
    for path in ['lib/roles/registry.ts','scripts/pbos/prepare-local-supabase-migrations.mjs',
                 'tests/acceptance/helpers/assertLocalSyntheticAuthTarget.mjs']:
        if command('git','hash-object',str(Path(__file__).resolve().parents[3]/path))!=command('git','rev-parse',base+':'+path):
            raise ValueError('unbound source')
    if command('git','diff','--name-only',base,'--','supabase','tests','lib','.github'):
        raise ValueError('candidate drift')
    target=folder/'preflight.json'
    if target.exists():
        saved=load('preflight')
        identity=saved['candidate']
        if (identity['sha']!=base or identity['tree']!=command('git','rev-parse',base+'^{tree}')
                or identity['configuration']!=digest([source['config'],command('git','rev-parse',base+':lib/roles/registry.ts')])
                or identity['fixture']!=digest(FIXTURES) or identity['production_reference']!=source['production']
                or saved['manifest_hash']!=digest(MANIFEST) or saved['run_id']!=digest(identity)):
            raise ValueError('changed inputs require a new scoped observation')
        if not (folder/'run.sqlite').is_file():
            raise ValueError('missing registry')
        registry=Registry(folder/'run.sqlite',identity)
        for key,row in registry.snapshot().items():
            if any(saved['registry'][key][k]!=v for k,v in row.items()):
                raise ValueError('registry changed')
            if row['receipt']:
                event=registry.db.execute('SELECT payload,prev FROM events WHERE hash=?',(row['receipt'],)).fetchone()
                if not event or digest([json.loads(event[0]),event[1]])!=row['receipt'] or json.loads(event[0])['observed']!=saved['registry'][key]['observed']:
                    raise ValueError('unverified receipt')
        print('Existing observation only, no redispatch:',registry.id)
        return
    probe=json.loads(command('node',str(Path(__file__).resolve().with_name('probe.mjs')),base))
    observation=probe['browser']['observation']
    check_target_denials(observation)
    if observation['negative_checks']!=probe['guardNegatives'] or observation['unchanged_after_denial'] is not True:
        raise ValueError('inconsistent dry-run results')
    source_tree=probe['tree']
    ledger=dict(source['ledger'])
    if len(source['ledger'])!=43 or set(ledger)!=set(range(1,44)) or any(type(v)!=bool for v in ledger.values()):
        raise ValueError('ambiguous mission index')
    hold=[f'M{i:02}' for i in ledger if not ledger[i]]
    identity=dict(sha=base,tree=source_tree,artifact=None,production_reference=source['production'],
                  environment=source['config']['environment'],schema=probe['schemaHash'],
                  configuration=digest([source['config'],probe['registry']]),fixture=digest(FIXTURES),
                  fixture_version=FIXTURES['version'],annex=MANIFEST['version'],commercial=None)
    registry=Registry(folder/'run.sqlite',identity)
    jobs=load('jobs')['jobs']
    if not jobs or any(j['head_sha']!=base for j in jobs):
        raise ValueError('wrong CI revision')
    statuses=[dict(name=j['name'],result=j['conclusion'],url=j['html_url']) for j in jobs]
    history=[]
    for mode in ('fresh','legacy'):
        job,=load(mode)['jobs']
        canary=next(s for s in job['steps'] if 'failed database assertions' in s['name'])
        stage=next((s for s in job['steps'] if 'Stage the legacy' in s['name']),None)
        if (mode=='legacy' and not stage) or stage and stage['conclusion']!=('success' if mode=='legacy' else 'skipped'):
            raise ValueError('wrong database mode')
        delta=command('git','diff','--name-only',job['head_sha'],base,'--','supabase/migrations').splitlines()
        history.append(dict(mode=mode,sha=job['head_sha'],result=job['conclusion'],canary=canary['conclusion'],
                            url=job['html_url'],changed_migrations=delta))
    migrated=set(source['hosted_versions'])
    # Version names alone cannot establish parity after legacy normalization.
    name_matches=sum(name.split('_')[0] in migrated for name,_,_ in probe['schema'])
    checks={
        'T01':('ISOLATION-UNBOUND',dict(guard_denials=probe['guardNegatives'],dry_run=observation,roles=probe['roles'],
               production_reference=source['production'],configuration=source['config'],synthetic_writes=0)),
        'T02':('CI-UNPROVEN',dict(jobs=statuses,required=['validate','Dependency security audit',
               'certify-local-database','Trusted localhost Scholar QA','Public browser QA'],dispatch=False)),
        'T03':('PARITY-UNPROVEN',dict(history=history,files=len(probe['schema']),hosted_versions=len(migrated),
               raw_version_matches=name_matches,backup_restore='unverified',hosted_parity='unverified'))}
    for key,(blocker,proof) in checks.items():
        if registry.claim(key,'builder','offline-observer'):
            registry.record_blocker(key,'offline-observer',blocker,proof)
    rows=registry.snapshot()
    for key,row in rows.items():
        row.update(case_id=key,case_key=registry.id+'/'+key,gate=CASES[key]['gate_id'],
                   dependency_status={dep:rows[dep]['status'] for dep in sorted(graph()[key])},
                   exact_review_link=None,failure_signature=None,last_run=None,blocker_id=None)
        if row['receipt']:
            event=json.loads(registry.db.execute('SELECT payload FROM events WHERE hash=?',(row['receipt'],)).fetchone()[0])
            if event.get('observed')!=checks[key][1]:
                raise ValueError('changed observation requires reconciliation')
            row.update(blocker_id=event['blocker_id'],last_run=event['time'],observed=event['observed'],
                       attempt_id=event['attempt_id'])
    files=set(command('git','ls-tree','-r','--name-only',base).splitlines())
    missing=sorted({path for case in CASES.values() for path in case['evidence_hooks'] if path not in files})
    report=dict(unavailable_hooks=missing,run_id=registry.id,candidate=identity,disposition='HOLD',frozen=False,
                open_missions=hold,registry=rows,manifest_hash=digest(MANIFEST))
    text=json.dumps(report,sort_keys=True,indent=2)
    with target.open('x') as stream:
        stream.write(text)
    print(registry.id,hold,[rows[k]['blocker_id'] for k in checks])


if __name__=='__main__':
    os.umask(0o077)
    prepare(Path(sys.argv[1]).resolve(strict=True))
