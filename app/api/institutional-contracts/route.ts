import {createServerSupabaseClient} from "@/lib/supabase/server";
import {privateResponse} from "@/lib/pbos/private-response";
import {makeDraftPost} from "@/lib/institutional-contracts/handler.mjs";
export const runtime="nodejs";
export const POST=makeDraftPost({getClient:createServerSupabaseClient,privateResponse,env:process.env});
