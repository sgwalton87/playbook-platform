// Only run against the disposable loopback Auth container. Never log credentials or responses.
import { randomBytes, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";

if (process.env.GITHUB_ACTIONS !== "true" || !readFileSync("supabase/config.toml","utf8").startsWith('project_id = "m01proof"')) {
  throw Error("Disposable CI only");
}
const base = "http://127.0.0.1:59999";
const email = randomUUID() + "@example.invalid";
const fresh = () => randomBytes(28).toString("hex") + "Az1!";
const known = "Password123!";
async function request(path, payload, token) {
  const response = await fetch(base + path, {
    method: path === "/user" ? "PUT" : "POST",
    redirect: "error",
    headers: { "Content-Type": "application/json", ...(token ? {Authorization: "Bearer " + token} : {}) },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(15000),
  });
  return {status: response.status, body: await response.json()};
}
function expectResult(result, valid, label) {
  if (!valid) {
    const code = result.body.error_code;
    throw Error(label + " failed, HTTP " + result.status + " " + (/^[a-z_]+$/.test(code) ? code : ""));
  }
  console.log("PASS " + label);
}
function leaked(result, label) {
  expectResult(result, result.status === 422 && result.body.weak_password?.reasons?.includes("pwned"), label);
}
leaked(await request("/signup", {email,password:known}), "direct signup rejected known breach");
const initial = fresh();
const signup = await request("/signup",{email,password:initial});
expectResult(signup, signup.status === 200 && signup.body.access_token, "random password accepted");
leaked(await request("/user",{password:known},signup.body.access_token), "direct update rejected known breach");
const password = fresh();
const change = await request("/user",{password},signup.body.access_token);
expectResult(change, change.status === 200 && change.body.id === signup.body.user.id, "clean replacement accepted");
const login = await request("/token?grant_type=password",{email,password});
expectResult(login,login.status === 200 && login.body.user?.id === signup.body.user.id,"new password login");
