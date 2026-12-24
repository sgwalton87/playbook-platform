import {notFound} from "next/navigation";
import QuoteReview from "./QuoteReview";
export const dynamic="force-dynamic";
export default function Page(){if(process.env.INSTITUTIONAL_CONTRACT_DRAFTS!=="enabled"||process.env.INSTITUTIONAL_QUOTE_REVIEW!=="enabled")notFound();return <QuoteReview/>}
