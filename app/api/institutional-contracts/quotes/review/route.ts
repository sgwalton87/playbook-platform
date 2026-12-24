import {createServerSupabaseClient} from "@/lib/supabase/server";
import {privateResponse} from "@/lib/pbos/private-response";
import {makeQuoteReviewPost} from "@/lib/institutional-contracts/quote-review.mjs";
export const runtime="nodejs";
export const POST=makeQuoteReviewPost({getClient:createServerSupabaseClient,privateResponse,env:process.env});
