export function normalizeReviewCommand(input:unknown):{op:string;p:object};
export function makeQuoteReviewPost(options:{
 getClient:()=>Promise<{auth:{getUser():Promise<{data:{user:unknown};error:unknown}>};rpc(name:string,args:{capability:string;review_capability:string;op:string;p:object}):PromiseLike<{data:unknown;error:unknown}>}>;
 privateResponse:(body:unknown,init?:ResponseInit)=>Response;
 env:Record<string,string|undefined>;
}):(req:Request)=>Promise<Response>;
