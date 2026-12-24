"""Read-only launch preparation. Run from the clean integration checkout."""
import copy, json, re, subprocess, sys
from pathlib import Path
from registry import MANIFEST, FIXTURES, graph, digest
from check_source import inspect_source


def files(sha):
    if not re.fullmatch('[0-9a-f]{40}', sha):
        raise ValueError('Full commit required')
    rows = subprocess.check_output(['git','ls-tree','-rz',sha]).decode().split('\0')
    result = {}
    for row in filter(None,rows):
        info,path = row.split('\t',1)
        mode,kind,oid = info.split()
        if mode in ('100644','100755') and kind=='blob':
            result[path] = oid
    return result


def validate(cases, fixture, tree):
    if [c['case_id'] for c in cases] != ['T%02d'%i for i in range(1,33)]:
        raise ValueError('Case sequence')
    a,b = fixture['A'],fixture['B']
    identities = [a['owner'],a['unrelated'],b['owner']]
    if len(set(identities))!=3 or not all(identities) or a['organization']==b['organization']:
        raise ValueError('Learner separation')
    if a['sequence']!=['empty','partial','full'] or 'private-reflection' not in fixture['other']:
        raise ValueError('Record continuity')
    x,y = fixture['credentials']
    if (x['verified'] is not True or y['verified'] is not False or x['title']!=y['title']
        or fixture['withdraw']!=x['id'] or any(x[k]==y[k] for k in ('id','issuer','course','date'))):
        raise ValueError('Ambiguous withdrawal control')
    expected = [['T05'],['T06'],['T06','T05'],['T06','T08'],['T06','T08']]
    rows = {}
    for c,parents in zip(cases[5:10],expected):
        key=c['case_id']
        required=['A','B']+([x['id']] if key in ('T08','T09') else [])
        if c['gate_id']!='G04' or c['dependencies']!=parents or c['fixture_ids']!=required:
            raise ValueError('Prerequisite drift '+key)
        rows[key]=dict(inputs=required,depends=parents,procedure=c['procedure'],
                       criteria=c['expected_assertions'],hooks=c['evidence_hooks'])
    hooks={p for c in cases for p in c['evidence_hooks']}
    if any(not c['evidence_hooks'] for c in cases[:10]) or hooks-tree.keys():
        raise ValueError('Missing evidence paths '+str(sorted(hooks-tree.keys())))
    return rows, {p:tree[p] for p in sorted(hooks)}


def report(sha,base):
    source=inspect_source(Path.cwd(),sha)
    candidate,prior=files(sha),files(base)
    cases=MANIFEST['cases']
    rows,hooks=validate(cases,FIXTURES,candidate)
    rejected=[]
    for name in ('identity','organization','withdrawal','issuer','trust','dependency','path','fixture'):
        f,c,t=copy.deepcopy(FIXTURES),copy.deepcopy(cases),candidate.copy()
        if name=='identity': f['B']['owner']=f['A']['owner']
        if name=='organization': f['B']['organization']=f['A']['organization']
        if name=='withdrawal': f['withdraw']='cred-b'
        if name=='issuer': f['credentials'][1]['issuer']=f['credentials'][0]['issuer']
        if name=='trust': f['credentials'][1]['verified']=True
        if name=='dependency': c[8]['dependencies'].remove('T08')
        if name=='path': del t[c[2]['evidence_hooks'][0]]
        if name=='fixture': c[7]['fixture_ids'].remove('cred-a')
        try: validate(c,f,t)
        except ValueError: rejected.append(name)
        else: raise AssertionError(name)
    paths={p for p in prior.keys()|candidate.keys() if p.startswith('supabase/migrations/') and p.endswith('.sql')}
    delta={p:dict(before=prior.get(p),after=candidate.get(p)) for p in sorted(paths) if prior.get(p)!=candidate.get(p)}
    return dict(source=source,comparison=base,manifest=digest(MANIFEST),fixture=digest(FIXTURES),
                without_hooks=[c["case_id"] for c in cases if not c["evidence_hooks"]],graph_sizes=[len(graph()),len(graph(True))],hooks=hooks,preparation=rows,
                rejected=rejected,migration_changes=delta,
                limits='Offline only. No registry mutation, database execution, rollback proof or launch credit.')


if __name__=='__main__':
    print(json.dumps(report(*sys.argv[1:]),indent=2))
