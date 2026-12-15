-- The public RPC is SECURITY INVOKER. Permit only its existing, authenticated
-- learner-checked implementation, without granting writes on any table.
-- The private schema must remain outside the exposed API schemas.
revoke execute on function private.redeem_store_product(uuid,jsonb,text) from public, anon;
grant execute on function private.redeem_store_product(uuid,jsonb,text) to authenticated;
