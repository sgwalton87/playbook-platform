import fs from "node:fs";
const origin = "https://example.invalid";
const id = (n) => "00000000-0000-4000-8000-00000000000" + n;
const owner = id(1),
  supervisor = id(2),
  email = "teacher@example.invalid";

export { origin, id, owner, supervisor, email };

export async function schema(db) {
  await db.exec(`create role anon;create role authenticated;create role service_role;create schema private;create schema auth;
create table support_relationships(id uuid,scholar_id uuid,supporter_id uuid,supporter_email text,relationship text,status text,ended_at timestamptz);
create table coach_verification_requests(coach_user_id uuid,school text,official_school_email text,status text);
create table counselor_verification_requests(counselor_user_id uuid,school text,official_email text,status text);
create table educator_verification_requests(educator_user_id uuid,school text,official_edu_email text,status text);
create table auth.users(id uuid,email text,email_confirmed_at timestamptz);
create table profiles(id uuid primary key,full_name text,role text,profile_mode text,is_active boolean default true,onboarding_completed boolean default true);
create table student_activities(id uuid,student_id uuid,activity_name text,activity_type text,role_title text,organization text,total_hours numeric,description text,created_at timestamptz default now());
create table achievements(id uuid,record_id uuid,title text,category text,organization text,role text,start_date date,end_date date,description text,updated_at timestamptz,deleted_at timestamptz);
create table playbook_records(id uuid,profile_id uuid,status text,deleted_at timestamptz);
insert into profiles values ('${owner}','Sample Learner','scholar'),('${supervisor}','Coach','coach');
insert into auth.users values ('${supervisor}','${email}',now());
insert into student_activities values ('${id(3)}','${owner}','Tutoring','Service','Tutor','School',12,'Literacy');`);
  const migration = fs.readFileSync(
    "supabase/migrations/20261222100000_dsr_issuance.sql",
    "utf8",
  );
  return migration;
}

export async function connectSupervisor(db) {
  await db.exec(`insert into support_relationships values ('${id(4)}','${owner}','${supervisor}','${email}','coach','active',null);
insert into coach_verification_requests values ('${supervisor}','School','${email}','approved');`);
}
