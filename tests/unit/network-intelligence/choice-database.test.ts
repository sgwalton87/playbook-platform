// @vitest-environment node
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { expect,it } from "vitest";

it("restores a private decision across sessions, rejects stale updates and undoes once",async()=>{
  const db=new PGlite();
  const a="00000000-0000-4000-8000-000000000001";
  const b="00000000-0000-4000-8000-000000000002";
  try {
    await db.exec(`create role anon; create role authenticated; create schema auth; create schema private;
      grant usage on schema private,auth to authenticated;
      create table auth.users(id uuid primary key);
      insert into auth.users values ('${a}'),('${b}');
      create function auth.uid() returns uuid language sql as $$ select current_setting('test.uid')::uuid $$;
      create function private.current_user_is_onboarded_learner() returns boolean language sql
        as $$ select current_setting('test.allowed')='yes' $$;`);
    await db.exec(readFileSync("supabase/migrations/20261218051822_network_action_choices.sql","utf8"));
    await db.exec(`set role authenticated; set test.uid='${a}'; set test.allowed='yes'`);
    const run=async(command:string,revision:string|null=null,owner=a)=>{
      const result=await db.query<{choice:{decision:string;revision:string;canUndo:boolean}}>(
        "select public.network_action_choice($1,'request',$2,$3) as choice",[owner,revision,command]);
      return result.rows[0].choice;
    };
    const first=await run("planned");
    const later=await run("later",first.revision);
    await expect(run("dismissed",first.revision)).rejects.toThrow();
    await expect(db.query("select * from private.network_action_choices")).rejects.toThrow();
    await db.exec(`set test.uid='${b}'`);
    await expect(run("read")).rejects.toThrow();
    expect((await run("read",null,b)).decision).toBe("undecided");
    await db.exec(`reset role; set role authenticated; set test.uid='${a}'`);
    expect(await run("read")).toEqual(later);
    expect(await run("undo",later.revision)).toMatchObject({decision:"planned",canUndo:false});
    await expect(run("undo",later.revision)).rejects.toThrow();
    await db.exec("set test.allowed='no'");
    await expect(run("read")).rejects.toThrow();
    await db.exec("set role anon");
    await expect(run("read")).rejects.toThrow();
  } finally {await db.close();}
},20000);
