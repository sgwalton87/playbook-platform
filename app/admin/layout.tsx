import { notFound, redirect } from "next/navigation";
import { requirePlatformOperator } from "@/lib/auth/requirePlatformOperator";
import OfficeBar from "./OfficeBar";
export const dynamic = "force-dynamic";
export const metadata = {title:"Back office",robots:{index:false,follow:false}};
export default async function Layout({children}:{children:React.ReactNode}) {
  const access=await requirePlatformOperator({requireActive:true});
  if(!access.authenticated) redirect("/login?next=/admin");
  if(!access.authorized) notFound();
  return <><OfficeBar/>{children}</>;
}
