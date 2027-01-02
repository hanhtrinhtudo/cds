import { apiClient } from "./apiClient";
import { AuditLog } from "../types";

export const auditService = {
  async getAuditLogs(options:{from?:string;to?:string;force?:boolean}={}): Promise<AuditLog[]> {
    const qs=new URLSearchParams(); if(options.from)qs.set("from",options.from); if(options.to)qs.set("to",options.to); qs.set("limit","2000");
    const payload=await apiClient.get<any>(`/api/audit-logs?${qs}`,undefined,options.force?{cache:"reload"}:{});
    const rows=Array.isArray(payload)?payload:payload?.items||payload?.events||[];
    const seen=new Set<string>();
    return rows.map((r:any,i:number)=>({id:String(r?.id||`${r?.time||r?.createdAt||""}|${r?.event||r?.action||""}|${r?.userId||r?.username||""}|${i}`),...r}))
      .filter((r:any)=>!seen.has(r.id)&&seen.add(r.id));
  }
};
export default auditService;
