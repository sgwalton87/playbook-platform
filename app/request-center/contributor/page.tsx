import {Suspense} from "react";
import Correspondence from "@/components/book-correspondence/Correspondence";
export const dynamic="force-dynamic";
export default function Page(){
 return <Suspense fallback={<p role="status">Loading Playbook…</p>}><Correspondence surface="contributor"/></Suspense>;
}
