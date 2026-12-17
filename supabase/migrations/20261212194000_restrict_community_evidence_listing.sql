-- A direct anon grant survives the original REVOKE FROM PUBLIC.
-- Keep signed-in and service access intact. No storage policy changes.
revoke execute on function public.get_own_community_verification_documents() from public, anon;
