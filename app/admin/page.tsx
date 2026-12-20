import Office from "./Office";
export default async function Page({searchParams}:{searchParams:Promise<{area?:string}>}){
  const {area}=await searchParams;
  return <Office key={area||"overview"} area={area||"overview"} finance={false} commit={process.env.VERCEL_GIT_COMMIT_SHA?.slice(0,7)}/>;
}
