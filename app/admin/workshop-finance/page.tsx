import {notFound} from "next/navigation";
import Register from "./Register";
export const dynamic="force-dynamic";
export default function Page(){
 if(process.env.WORKSHOP_FINANCE!=="enabled")notFound();
 return <Register/>;
}
