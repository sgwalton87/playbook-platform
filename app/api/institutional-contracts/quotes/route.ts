import {createServerSupabaseClient} from "@/lib/supabase/server";
import {privateResponse} from "@/lib/pbos/private-response";
import {makeQuotePost} from "@/lib/institutional-contracts/quote-intake.mjs";
export const runtime="nodejs";
export const POST=makeQuotePost({getClient:createServerSupabaseClient,privateResponse,env:process.env});
