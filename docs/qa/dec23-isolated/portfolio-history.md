# Earlier portfolio fixtures

Release Engineering · December 23, 2026

Historical source only. These refer to the older offline checkout layout and fixed migration hashes. Use [the current annex](../../../scripts/qa/launch/) for preparation. Do not run these against a provider.

## combined.mjs

SHA-256 3422849c24a73ddb9776948600baa476a7d56abb150c38702449363bb55e1f6b

```js
// T03 offline compatibility only. Patch the pending #559 file in a disposable copy.
// The existing main block migration precedes optional media in timestamp order.
// Never rewrite an applied migration or send this fixture to a hosted database.
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {createHash} from "node:crypto";
import {mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {PGlite} from "../integration/node_modules/@electric-sql/pglite/dist/index.js";

const main = "e0205e7009f59ab30e6429f933bea0696c0a473d";
const head = "4121ebdd561829129e4b5d3b8736511affe162b8";
const hash = data => createHash("sha256").update(data).digest("hex");
function migration(rev, file, checksum) {
  const content = execFileSync("git",["show",rev+":supabase/migrations/"+file],{encoding:"utf8"});
  assert.equal(hash(content),checksum,file);
  return content;
}
function shared(file, checksum) {
  const sql = migration(main,file,checksum);
  assert.equal(migration(head,file,checksum),sql);
  return sql;
}
function section(sql, start, end) {
  const from = sql.indexOf(start), to = sql.indexOf(end,from);
  assert.ok(from>=0 && to>from);
  return sql.slice(from,to);
}
const original = shared("202608160069_governed_portfolio_nil_media_kit.sql",
  "64550db3590831cdbbb2e5479f1c57d4b7b169b53becf8bd3928ed5adafe0e51");
const authority = shared("202608180100_messaging_block_user_authority.sql",
  "39245fc38fa90a6f539d07d88d967eed717e1ffeadf751bb6aaaef946d1e404c");
const withdrawal = migration(main,"20261216212200_portfolio_block_withdrawal.sql",
  "ff11ec2c711d7d0bcc407bda7c3f2b7ce0b86e1e78db5d4f4d702b24afe7130a");
const name = "20261222150000_optional_media_summary.sql";
const pending = migration(head,name,"765a37b51af83012b73626ecf2ed5d595a1b78489d1c9d5ec8d403983fc09d94");
const guard = "and not private.user_block_exists(auth.uid(), portfolio_shares.scholar_id)";

const candidate = readFileSync('supabase/migrations/'+name,'utf8');
assert.equal(hash(candidate),'48f77b34a59bcd8835ee97f28123279a20b2fe5884572d9ae830bafc26240082');
const preflight=readFileSync('supabase/tests/portfolio_share_authority_preflight.sql','utf8');
const check = "do $$ declare body text; begin " + section(preflight,
  "select pg_get_functiondef('private.resolve_portfolio_share(text)'::regprocedure) into body;",
  "select pg_get_functiondef('private.revoke_portfolio_share(text)'::regprocedure) into body;") + " end $$;";
const fixture = JSON.parse(readFileSync("../../app/scripts/qa/launch/fixtures.json"));
assert.deepEqual([fixture.A.owner,fixture.B.owner],["a1","b1"]);
const uuid = id => "00000000-0000-4000-8000-0000000000"+id;
const a = uuid(fixture.A.owner), b = uuid(fixture.B.owner);
const setup = `
  create role authenticated;
  create role anon;
  create schema auth;
  create schema private;
  grant usage on schema auth,private to authenticated,anon;
  create function auth.uid() returns uuid language sql stable as $$
    select nullif(current_setting('fixture.uid',true),'')::uuid $$;
  create table profiles(id uuid primary key, full_name text, username text, bio text,
    avatar_url text, cover_url text, nil_instagram text, instagram text, nil_tiktok text,
    tiktok text, nil_twitter text, twitter text, nil_brand_interests text[]);
  create table athlete_profiles(id uuid primary key, scholar_id uuid references profiles,
    sport text, position text, secondary_position text, graduation_year int, highlight_url text);
  create table portfolio_shares(share_id text primary key, scholar_id uuid references profiles,
    status text, target_use text, expires_at timestamptz, packet jsonb);
  create table user_blocks(blocker_id uuid references profiles, blocked_user_id uuid references profiles);
  ${section(original,"create or replace function private.resolve_portfolio_share(","comment on function public.create_nil_media_kit_share")}
  ${section(authority,"create or replace function private.user_block_exists(","create or replace function private.pbos_conversation_peer_id(")}
  revoke all on function private.user_block_exists(uuid,uuid) from public,anon,authenticated;
  insert into profiles(id,full_name) values ('${a}','A'),('${b}','B');
  insert into user_blocks values ('${a}','${b}');
  insert into portfolio_shares values
    (repeat('a',64),'${a}','active','nil',null,'{"include_media_summary":true}'),
    (repeat('b',64),'${b}','active','nil',null,'{}'),
    (repeat('c',64),'${a}','revoked','nil',null,'{}'),
    (repeat('d',64),'${a}','active','nil','2000-01-01 UTC','{}');
`;
async function verify(db,withAlbum=false) {
  await db.transaction(async tx => {
    const resolve = async key => (await tx.query(
      "select scholar,media from public.resolve_portfolio_share($1)",[key.repeat(64)])).rows;
    await tx.exec("set local role authenticated");
    for (const [viewer,own,other] of [[a,"a","b"],[b,"b","a"]]) {
      await tx.query("select set_config('fixture.uid',$1,true)",[viewer]);
      assert.deepEqual(await resolve(other),[]);
      assert.deepEqual(await resolve(own),[{scholar:{displayName:own.toUpperCase()},
        media:withAlbum && own==="a"?{profileMediaCount:1}:{}}]);
    }
    await tx.exec("set local role anon");
    await tx.query("select set_config('fixture.uid','',true)");
    assert.deepEqual(await resolve("b"),[{scholar:{displayName:"B"},media:{}}]);
    for (const key of ["c","d"]) assert.deepEqual(await resolve(key),[]);
  });
}
const definition = async db => (await db.query(
  "select pg_get_functiondef('private.resolve_portfolio_share(text)'::regprocedure) as sql")).rows[0].sql;
// Compare the restored catalog and rows, including privileges on both resolver functions.
async function snapshot(db) {
  const rows = async sql => (await db.query(sql)).rows;
  return hash(JSON.stringify({
    profiles: await rows("select * from profiles order by id"),
    blocks: await rows("select * from user_blocks order by blocker_id, blocked_user_id"),
    shares: await rows("select * from portfolio_shares order by share_id"),
    resolvers: await rows(`select n.nspname, pg_get_functiondef(p.oid) as body, p.proacl::text as acl
      from pg_proc p join pg_namespace n on n.oid=p.pronamespace
      where n.nspname in ('public','private') and p.proname='resolve_portfolio_share'
      order by n.nspname, p.oid::regprocedure::text`),
    constraints: await rows(`select conrelid::regclass::text as rel, conname, pg_get_constraintdef(oid) as def
      from pg_constraint where connamespace='public'::regnamespace order by rel, conname`),
  }));
}
let fresh, backup, legacy;
const db = new PGlite();
try {
  await db.exec(setup);
  await db.exec("begin;"+pending);
  await assert.rejects(db.exec(check), /Check account blocks before loading any portfolio profile or media/);
  await db.exec("rollback");
  // Reduced release baseline, then simulated transaction rollback.
  const baseline = await definition(db);
  await db.exec("begin;"+candidate);
  await db.exec("rollback");
  assert.equal(await definition(db),baseline);
  await db.exec(candidate);
  await db.exec(check);
  await verify(db);
  fresh = await snapshot(db);
} finally { await db.close(); }
const upgraded = new PGlite();
try {
  await upgraded.exec(setup);
  await upgraded.exec(withdrawal);
  legacy = await snapshot(upgraded);
  backup = await upgraded.dumpDataDir();
  const before = await definition(upgraded);
  assert.ok(before.includes(guard));
  assert.ok(!pending.includes(guard),"Reconcile the patch with the current PR");
  await upgraded.exec("begin;"+candidate);
  assert.ok((await definition(upgraded)).includes(guard));
  await upgraded.exec("rollback");
  assert.equal(await definition(upgraded),before);
  assert.equal(await snapshot(upgraded),legacy);
  await upgraded.exec(candidate);
  await upgraded.exec(check);
  assert.equal(await snapshot(upgraded),fresh);
  await verify(upgraded);
  await upgraded.exec(`create table album_media(user_id uuid);
    insert into album_media values ('${a}'),('${b}'),('${b}')`);
  await verify(upgraded,true);
} finally { await upgraded.close(); }
const restored = new PGlite({loadDataDir:backup});
try {
  assert.equal(await snapshot(restored),legacy);
  await restored.exec(candidate);
  await restored.exec(check);
  await verify(restored);
  assert.equal(await snapshot(restored),fresh);
  console.log(JSON.stringify({fresh,legacy,restoreAndReplay:true,oldResolverRejected:true,resolverChecks:3,caseId:"T03",main,head,patchedSQL:hash(candidate),
    fixture:"reduced synthetic",releaseBase:true,mainUpgrade:true,rollback:true,
    bilateralBlock:true,optionalMedia:true,expiredAndRevokedDenied:true,gate:"HOLD"}));
} finally { await restored.close(); }
```

## matrix.py

SHA-256 eb99a04550e4c5caffcdfd44cc2e118b5124fafbfb380d50e149cdfbf49c1920

```python
from pathlib import Path
import sqlite3, itertools, re, hashlib
migration=Path('supabase/migrations/20261222150000_optional_media_summary.sql')
source=migration.read_text()
assert hashlib.sha256(source.encode()).hexdigest()=='48f77b34a59bcd8835ee97f28123279a20b2fe5884572d9ae830bafc26240082'
test=Path('supabase/tests/portfolio_share_authority_preflight.sql').read_text()
needle=re.search(r"or position\(\s*'(.+)'\s+in regexp_replace\(body,",test).group(1).replace("''","'")
guard='and not private.user_block_exists(auth.uid(), portfolio_shares.scholar_id)'
def normalized(s):
    return ' '.join(s.split())
assert needle in normalized(source)
assert needle not in normalized(source.replace(guard,''))
assert needle not in normalized(source.replace(guard,'')+'\n'+guard)
assert needle not in normalized(source.replace(guard,guard.replace('not ','')))
assert needle not in normalized(source.replace(guard,guard.replace('auth.uid()', 'null')))
assert needle in normalized(source.replace('     and','\n\tand'))
assert 'supabase/tests/portfolio_share_authority_preflight.sql' in Path('.github/workflows/database-certification.yml').read_text()
# Evaluate only the two extracted selection expressions, using SQLite equivalents for schema and clock.
helper=Path('supabase/migrations/202608180100_messaging_block_user_authority.sql').read_text().split('create or replace function private.user_block_exists(')[1].split('as $$')[1].split('$$;')[0].strip()
helper=helper.replace('public.user_blocks','user_blocks').replace('p_user_a',':viewer').replace('p_user_b',':owner')
predicate=source.split('from public.portfolio_shares')[1].split(';')[0]
predicate=predicate.replace('private.user_block_exists(auth.uid(),','block_exists(:viewer,').replace('requested_share_id',':requested').replace('now()',':clock')
db=sqlite3.connect(':memory:')
db.executescript('create table user_blocks(blocker_id, blocked_user_id);create table portfolio_shares(share_id,scholar_id,status,expires_at,target_use);')
db.create_function('block_exists',2,lambda viewer,owner:db.execute(helper,dict(viewer=viewer,owner=owner)).fetchone()[0])
tested=allowed=0
for edges in [[],[('a','b')],[('b','a')],[('a','b'),('b','a')],[('c','b')]]:
    db.execute('delete from user_blocks')
    db.executemany('insert into user_blocks values (?,?)',edges)
    for owner,status,expires,target in itertools.product('ab',['active','revoked','pending'],[None,9,10,11],['nil','other']):
        db.execute('delete from portfolio_shares')
        db.execute('insert into portfolio_shares values (?,?,?,?,?)',('x'*64,owner,status,expires,target))
        for viewer,key in itertools.product([None,'a','b','c'],['x'*64,'y'*64]):
            blocked=(owner,viewer) in edges or (viewer,owner) in edges
            expected=key=='x'*64 and status=='active' and target=='nil' and (expires is None or expires>10) and not blocked
            result=db.execute('select count(*) from portfolio_shares '+predicate,dict(viewer=viewer,requested=key,clock=10)).fetchone()[0]
            assert result==int(expected),(viewer,owner,status,expires,target)
            tested+=1
            allowed+=result
print(dict(predicate_cases=tested,allowed=allowed,denied=tested-allowed,preflight_string_checks=6,workflow_reference=True))
```
