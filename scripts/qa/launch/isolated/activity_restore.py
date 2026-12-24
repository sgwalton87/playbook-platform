"""Local-only T03 diagnostic. No existing server, URL, credentials or dump as input."""
import hashlib
import json
import os
from pathlib import Path
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[4]
PINS = {
    ".github/workflows/database-certification.yml":
        "06b23a6c719505ec98954615ffe92b9cd96a6fe54ed8fd7beec117ccbb70773f",
    "supabase/migrations/20261217051000_student_activities_baseline.sql":
        "5bc34348a8122ed9b6d5b78d5f73f8cdbc5ff3dd0604eb98d7c338fb728110c4",
    "scripts/qa/legacy-activities.sql":
        "0074771abddd4968e5552ea718f621306506cc155747af603aea2e90f61fc241",
}


def require(condition, message):
    if not condition:
        raise RuntimeError(message)


def inputs():
    files = []
    for name, digest in PINS.items():
        data = (ROOT / name).read_bytes()
        require(hashlib.sha256(data).hexdigest() == digest, f"Review changed input {name}")
        files.append(data.decode())
    workflow, fresh, upgrade = files
    start = workflow.index("create table public.student_activities(")
    end = workflow.index("\n          SQL\n", start)
    return fresh, workflow[start:end], upgrade


# Minimal Auth, profile and learner dependencies. Only the activity DDL is real.
BASE = """
create schema auth;
create schema private;
create table auth.users(id uuid primary key);
create table public.profiles(id uuid primary key references auth.users, ready boolean not null);
create function auth.uid() returns uuid language sql stable as
$$ select current_setting('request.jwt.claim.sub',true)::uuid $$;
create function private.current_user_is_onboarded_learner() returns boolean
language sql stable security definer set search_path='' as
$$ select ready from public.profiles where id=auth.uid() $$;
grant usage on schema auth,private to authenticated;
insert into auth.users values ('00000000-0000-4000-8000-000000000001'),
 ('00000000-0000-4000-8000-000000000002'), ('00000000-0000-4000-8000-000000000003');
insert into public.profiles select id, right(id::text,1) <> '3' from auth.users;
"""
SEED = """
insert into public.student_activities(id,student_id,activity_type,activity_name,created_at)
select ('10000000-0000-4000-8000-00000000000'||n)::uuid,
       ('00000000-0000-4000-8000-00000000000'||n)::uuid,
       'Service','Shared title','2026-01-02T00:00:00Z' from generate_series(1,3) n;
"""
ROWS = "select to_jsonb(a)::text from public.student_activities a order by id"
CATALOG = {
    "columns": """select attname,format_type(atttypid,atttypmod),attnotnull,
        pg_get_expr(adbin,adrelid) from pg_attribute left join pg_attrdef
        on adrelid=attrelid and adnum=attnum where attrelid='public.student_activities'::regclass
        and attnum>0 and not attisdropped order by 1""",
    "keys_checks": """select pg_get_constraintdef(oid),convalidated from pg_constraint
        where conrelid='public.student_activities'::regclass order by 1,2""",
    "indexes": """select pg_get_indexdef(indexrelid),indisvalid from pg_index
        where indrelid='public.student_activities'::regclass order by 1""",
    "policies": """select policyname,permissive,roles,cmd,qual,with_check from pg_policies
        where schemaname='public' and tablename='student_activities' order by 1""",
    "rls": """select relrowsecurity,relforcerowsecurity from pg_class
        where oid='public.student_activities'::regclass""",
    "grants": """select grantee,privilege_type,is_grantable,column_name
        from information_schema.column_privileges where table_schema='public'
        and table_name='student_activities' order by 1,2,3,4""",
    "stub_functions": """select pg_get_functiondef(oid) from pg_proc
        where pronamespace in ('auth'::regnamespace,'private'::regnamespace) order by proname""",
}


def digest(data):
    return hashlib.sha256(data.encode()).hexdigest()


def exercise(run, root):
    fresh, legacy, upgrade = inputs()

    def sql(db, statement, expected_error=None):
        return run("psql", "-XqAt", "-v", "ON_ERROR_STOP=1", "-d", db,
                   input=statement, expected_error=expected_error)

    require(sql("postgres", "show listen_addresses;") == "", "TCP listeners enabled")
    require(Path(sql("postgres", "show data_directory;")).resolve() ==
            (Path(root) / "cluster").resolve(), "unexpected database cluster")

    def inspect(db):
        rows = sql(db, ROWS)
        items = [json.loads(line) for line in rows.splitlines()]
        require(len(items) == 3, "fixture count changed")
        for n, item in enumerate(items, 1):
            owner = f"00000000-0000-4000-8000-{n:012}"
            key = f"10000000-0000-4000-8000-{n:012}"
            require(item["student_id"] == owner and item["id"] == key
                    and item["activity_name"] == "Shared title" and item["verified"] is False,
                    "fixture changed")
            visible = sql(db, f"set role authenticated; set request.jwt.claim.sub='{owner}';"
                          "select id from public.student_activities order by id;")
            require(visible == (key if n < 3 else ""), f"owner isolation failed on {db}")
        sql(db, "set role anon; select id from public.student_activities;",
            "permission denied for table student_activities")
        grants = sql(db, """select privilege_type from information_schema.column_privileges
            where table_schema='public' and table_name='student_activities'
            and grantee in ('authenticated','anon','PUBLIC')
            and (grantee <> 'authenticated' or privilege_type <> 'SELECT')""")
        require(not grants, "unexpected activity grants")
        return {"rows": digest(rows), **{k: sql(db, q) for k, q in CATALOG.items()}}

    sql("postgres", "create role anon; create role authenticated;")
    for db in ("fresh", "legacy", "guard", "restored"):
        sql("postgres", f"create database {db} template template0;")
    sql("fresh", BASE + fresh + SEED)
    sql("legacy", BASE + legacy + "\nbegin;\n" + upgrade + "\ncommit;\n" + SEED)
    sql("guard", BASE + legacy)
    for mutation, message in (
        ("alter table public.student_activities disable row level security;", "RLS required"),
        ("create policy unexpected on public.student_activities for select using (false);",
         "Unexpected legacy activity fixture"),
        ("alter table public.student_activities drop constraint student_activities_student_id_fkey;",
         "Unexpected legacy activity fixture"),
    ):
        sql("guard", "begin; " + mutation + "\n" + upgrade + "\ncommit;", message)
    sql("guard", SEED)
    before = sql("guard", ROWS)
    sql("guard", "begin;\n" + upgrade + "\ncommit;", "Activities changed since inspection")
    require(sql("guard", ROWS) == before, "nonempty guard lost rows")
    left, right = inspect("fresh"), inspect("legacy")
    run("pg_dump", "-Fc", "-Z0", "-f", "isolated.dump", "-d", "legacy")
    run("pg_restore", "--exit-on-error", "--single-transaction", "-d", "restored", "isolated.dump")
    require(inspect("restored") == right, "restore drift")
    drift = sorted(k for k in left if left[k] != right[k])
    def fingerprints(snapshot):
        return {k: digest(v) if k != "rows" else v for k, v in snapshot.items()}

    details = {}
    for k in drift:
        if k in ("policies", "keys_checks"):
            a, b = set(left[k].splitlines()), set(right[k].splitlines())
            details[k] = {"only_fresh": sorted(a - b), "only_legacy": sorted(b - a)}
    print(json.dumps(dict(scope="synthetic activity slice", gate="HOLD",
                          fresh=fingerprints(left), legacy=fingerprints(right),
                          differences=drift, details=details,
                          restore="matched legacy", populated_guard="refused unchanged",
                          rows_per_database=3, visibility_checks=12, refusal_checks=4), sort_keys=True))
    require(not drift, "schema differences: " + ", ".join(drift))


def main():
    require(os.geteuid() != 0, "use a non-root local account")
    # Never inherit libpq, service, password, shell profile or application settings.
    with tempfile.TemporaryDirectory(prefix="pb-", dir="/tmp") as root:
        env = dict(PATH=os.environ["PATH"], HOME=root, PGHOST=root, PGPORT="5432",
                   PGUSER="fixture", LC_ALL="C", PGTZ="UTC", PGCONNECT_TIMEOUT="4")
        def run(*args, input=None, expected_error=None):
            proc = subprocess.run(args, input=input, env=env, cwd=root, text=True,
                                  capture_output=True, timeout=60)
            if expected_error:
                require(proc.returncode == 3 and expected_error in proc.stderr,
                        "unexpected negative control result: " + proc.stderr[:240])
            else:
                require(proc.returncode == 0, args[0] + ": " + proc.stderr[:300])
            return proc.stdout.strip()

        run("initdb", "-D", "cluster", "-U", "fixture", "-A", "trust", "-E", "UTF8")
        # A private 0700 socket directory, no TCP listeners. No shell input from callers.
        run("pg_ctl", "-D", "cluster", "-l", "server.log", "-w", "start",
            "-o", f"-c listen_addresses='' -k {root} -p 5432")
        try:
            exercise(run, root)
        finally:
            run("pg_ctl", "-D", "cluster", "-m", "fast", "-w", "stop")


if __name__ == "__main__":
    main()
