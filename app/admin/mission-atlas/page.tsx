import { notFound, redirect } from "next/navigation";
import { requirePlatformOperator } from "@/lib/auth/requirePlatformOperator";
import { parseSnapshot } from "@/lib/mission-atlas/graph";
import MissionAtlas from "./MissionAtlas";

export const dynamic="force-dynamic";
export const metadata={title:"Mission atlas",robots:{index:false,follow:false}};

export default async function AtlasPage(){
  const access=await requirePlatformOperator({requireActive:true});
  if(!access.authenticated) redirect("/login?next=/admin/mission-atlas");
  if(!access.authorized) notFound();
  const snapshot=parseSnapshot(process.env.PBOS_MISSION_ATLAS_JSON ?? "");
  if(!(await requirePlatformOperator({requireActive:true})).authorized) notFound();
  return <MissionAtlas snapshot={snapshot}/>;
}
