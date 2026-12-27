import {Prisma,type ExternalSourceLead,type PrismaClient,type SourceLeadRecordEvent} from '@prisma/client';
import {digest} from './sourceLeadRules';
import {recordSnapshot} from './sourceLeadRecords';

type Db=Pick<Prisma.TransactionClient|PrismaClient,'sourceLeadRecordEvent'>;
const recordAfter=(event:{afterSnapshot:Prisma.JsonValue}|null|undefined)=>(event?.afterSnapshot as any)?.record;

// An event's "before" is normally the "after" of the same record's previous event, and storing it twice was a third of
// this table. It is stored only when it differs from that, or when there is no previous event. A null on an event that
// does have a previous one therefore means "the same as the previous after"; on a first event it means the record is new.
export async function beforeToStore(tx:Db,old:ExternalSourceLead):Promise<Prisma.InputJsonValue|typeof Prisma.DbNull>{
 const before=JSON.parse(JSON.stringify(recordSnapshot(old)));
 const previous=await tx.sourceLeadRecordEvent.findFirst({where:{leadId:old.id},orderBy:[{createdAt:'desc'},{id:'desc'}],select:{afterSnapshot:true}});
 const known=recordAfter(previous);
 return known!==undefined&&digest(known)===digest(before)?Prisma.DbNull:before;
}

// Rows are one record's events, oldest first and without gaps, as the history route reads them.
export async function withBefore(db:Db,rows:SourceLeadRecordEvent[]):Promise<SourceLeadRecordEvent[]>{
 if(!rows.length)return rows;
 const first=rows[0];
 let known=first.beforeSnapshot!==null?undefined:recordAfter(await db.sourceLeadRecordEvent.findFirst({
  where:{leadId:first.leadId,OR:[{createdAt:{lt:first.createdAt}},{createdAt:first.createdAt,id:{lt:first.id}}]},
  orderBy:[{createdAt:'desc'},{id:'desc'}],
 }));
 return rows.map(row=>{const full={...row,beforeSnapshot:row.beforeSnapshot??known??null};known=recordAfter(row);return full;});
}
