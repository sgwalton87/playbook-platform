import {notFound} from "next/navigation";
import QuoteRegister from "./QuoteRegister";
export const dynamic="force-dynamic";
export default function Page(){if(process.env.INSTITUTIONAL_CONTRACT_DRAFTS!=="enabled")notFound();return <QuoteRegister/>}
