export type LoadStatus="loading"|"success"|"empty"|"stale"|"error";
export interface LoadState<T>{status:LoadStatus;data:T|null;error:string;updatedAt:string|null}
export const loadingState=<T>(previous?:LoadState<T>):LoadState<T>=>previous?.data!=null?{...previous,status:"stale"}:{status:"loading",data:null,error:"",updatedAt:null};
export const successState=<T>(data:T,now=new Date()):LoadState<T>=>({status:Array.isArray(data)&&data.length===0?"empty":"success",data,error:"",updatedAt:now.toISOString()});
export const errorState=<T>(previous:LoadState<T>|undefined,message="Chưa tải được dữ liệu."):LoadState<T>=>previous?.data!=null?{...previous,status:"stale",error:message}:{status:"error",data:null,error:message,updatedAt:null};
export async function settleSources<T extends Record<string,Promise<unknown>>>(sources:T){const entries=Object.entries(sources);const settled=await Promise.allSettled(entries.map(([,p])=>p));return Object.fromEntries(entries.map(([k],i)=>[k,settled[i]])) as {[K in keyof T]:PromiseSettledResult<Awaited<T[K]>>};}
