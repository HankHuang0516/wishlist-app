import {Prisma} from '@prisma/client';
import {randomUUID} from 'crypto';

// Registration/transfer/revocation touch several aliases of one provider token.
// Serialize only their short DB transactions; never hold this across provider I/O.
export async function lockPushDeviceRegistry(tx:Prisma.TransactionClient){
 await tx.$executeRaw`SELECT pg_advisory_xact_lock(1464627283, 1)`;
}
export const MAX_PUSH_INSTALLATION_HISTORY=100;
// A device gets notices only while the sign-in that registered it lasts: a phone whose App sign-in ended shows
// 「登入已失效」 and must not keep showing that account's chats on its lock screen (Hank 2026-12-07). A credential
// without an end (an API key, or a token signed without exp) counts for 7 days, an App sign-in, from each registration.
export const PUSH_SESSION_FALLBACK_MS=7*86400000;
export const liveDeviceWhere=(now=new Date())=>({expoPushToken:{not:null},sessionExpiresAt:{gt:now}});
export const deviceIsLive=(device:{expoPushToken:string|null;sessionExpiresAt:Date|null},now=new Date())=>!!device.expoPushToken&&!!device.sessionExpiresAt&&device.sessionExpiresAt>now;
export async function pruneExpiredPushSessions(tx:Prisma.TransactionClient,userId:number,authVersion:number,now=new Date()){
 // An auth-version change already rejects every delayed request from the old
 // session, so its device/token/fence rows can be removed without resurrection.
 await tx.pushDevice.deleteMany({where:{userId,authVersion:{not:authVersion}}});
 // A registration whose sign-in ended never receives again and no provider rejection will ever clear it: drop its token
 // so the server stops keeping it and it no longer holds one of the ten device slots. The row stays as the version fence.
 const ended=await tx.pushDevice.findMany({where:{userId,expoPushToken:{not:null},OR:[{sessionExpiresAt:null},{sessionExpiresAt:{lte:now}}]},select:{id:true,bindingId:true}});
 for(const device of ended)await revokePushBinding(tx,device.id,device.bindingId);
}
export async function revokePushBinding(tx:Prisma.TransactionClient,id:string,bindingId:string){
 // Caller owns the registry lock. Match the original binding so a late provider
 // receipt cannot revoke a newer owner or a later registration of this device.
 const device=await tx.pushDevice.findFirst({where:{id,bindingId},select:{id:true}});
 if(!device)return false;
 await tx.pushDelivery.deleteMany({where:{deviceId:id}});
 await tx.pushDevice.updateMany({where:{id,bindingId},data:{expoPushToken:null,bindingId:randomUUID()}});
 return true;
}
