import {notFound} from "next/navigation";
import DraftRegister from "./DraftRegister";
export const dynamic="force-dynamic";
export default function Page(){if(process.env.INSTITUTIONAL_CONTRACT_DRAFTS!=="enabled")notFound();return <DraftRegister/>}
