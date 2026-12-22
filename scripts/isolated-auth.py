# On the disposable GitHub runner only. No project credentials or external database.
import subprocess as sp,json,os,time
assert os.environ.get("GITHUB_ACTIONS")=="true"
def docker(*args):
    return sp.check_output(["docker",*args],text=True).strip()
name="supabase_auth_playbook-platform-local"
cfg=json.loads(docker("inspect",name))[0]
network,=cfg["NetworkSettings"]["Networks"]
assert network.startswith("supabase_network_")
env=dict(pair.split("=",1) for pair in cfg["Config"]["Env"])
env.update(GOTRUE_PASSWORD_HIBP_ENABLED="true",GOTRUE_PASSWORD_HIBP_FAIL_CLOSED="true")
old=name+"_rollback"
docker("stop",name)
docker("rename",name,old)
try:
    sp.run(["docker","run","-d","--network",network,"--name",name,*[arg for k in env for arg in ("-e",k)],cfg["Image"],*cfg["Config"]["Cmd"]],env={**os.environ,**env},check=True,stdout=sp.DEVNULL)
    for i in range(45):
        if sp.call(["curl","-fs","http://127.0.0.1:54321/auth/v1/health"],stdout=sp.DEVNULL)==0:break
        time.sleep(1)
    else:raise RuntimeError("Auth did not start")
    sp.run(["node","scripts/direct-auth-check.mjs"],check=True)
finally:
    docker("rm","-f",name)
    docker("rename",old,name)
    docker("start",name)
    for i in range(45):
        if sp.call(["curl","-fs","http://127.0.0.1:54321/auth/v1/health"],stdout=sp.DEVNULL)==0:break
        time.sleep(1)
    else:raise RuntimeError("Auth rollback unavailable")
    print("PASS original Auth container restored")
