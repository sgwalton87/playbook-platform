import {createServerSupabaseClient} from "@/lib/supabase/server";
import {privateResponse} from "@/lib/pbos/private-response";
import {makeDraftPdfPost} from "@/lib/institutional-contracts/pdf-handler.mjs";
export const runtime="nodejs";
export const POST=makeDraftPdfPost({getClient:createServerSupabaseClient,privateResponse,env:process.env});
