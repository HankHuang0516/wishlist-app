import {readFileSync} from 'fs';
import {join} from 'path';
import {plainlyNew} from '../lib/plainlyNew';
import {discoveryQuery,filterCondition,filterDiscovery,type DiscoveryProduct} from '../lib/discovery';
import {eligible} from '../lib/discoveryCp';

test('the web label and the server filter read the same rule',()=>{
 const copy=(side:string)=>readFileSync(join(__dirname,'../../..',side,'src/lib/plainlyNew.ts'),'utf8');
 expect(copy('server')).toBe(copy('client'));
});
test.each(['一番賞A賞全新未拆','無印良品床頭板全新未拆封','黑色格紋眼罩全新'])('finds 全新 anywhere in the name: %s',title=>{
 expect(plainlyNew(title)).toBe(true);expect(filterCondition({condition:'UNKNOWN',title})).toBe('NEW');
});
test.each(['墨鏡 幾乎全新','非全新主機','附全新電池的相機','兒童安全新款座椅','九成新外套','電視'])('keeps a doubtful name out of the filter: %s',title=>
 expect(filterCondition({condition:'UNKNOWN',title})).toBe('UNKNOWN'));
test('a recorded condition always wins',()=>expect(filterCondition({condition:'USED',title:'外套全新未拆'})).toBe('USED'));
test('the 全新 filter returns both kinds, and price comparison still trusts the strict reading only',()=>{
 const item=(id:string,title:string,condition:string)=>({kind:'source',id,key:'source:'+id,title,description:'',brand:null,condition,mainId:'home',subId:'other',county:null,price:100,currency:'TWD',priceUnitVerified:true}) as unknown as DiscoveryProduct;
 const all=[item('1','全新烤箱','NEW'),item('2','公仔A賞全新未拆','UNKNOWN'),item('3','二手書桌','USED'),item('4','書桌','UNKNOWN')];
 const ids=(condition:string)=>filterDiscovery(all,discoveryQuery({condition})).map(p=>p.id);
 expect(ids('NEW')).toEqual(['1','2']);expect(ids('UNKNOWN')).toEqual(['4']);expect(ids('USED')).toEqual(['3']);
 expect(all[1].condition).toBe('UNKNOWN');expect(eligible(all[1])).toBe(false);
});
