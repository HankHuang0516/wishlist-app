import {readFileSync} from 'fs';
import {join} from 'path';
import {plainlyNew,saysNew} from '../lib/plainlyNew';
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
const NOTE='照片為賣家實拍。商品所在地僅為來源標示；面交與庫存須至原賣場確認。';
const said=(description:string,title='布丁狗長尾夾',kind='source')=>filterCondition({condition:'UNKNOWN',title,description,kind:kind as DiscoveryProduct['kind']});
test.each(['旋轉拍賣商品，標價169元。全新。','旋轉拍賣商品，標價1,280元。全新，附吊牌。','露天直購商品，標價50元。全新；物品所在地：台灣.高雄市。','蝦皮賣場商品，標價59980元。全新，台灣公司貨。',
 '旋轉拍賣商品，標價100元。全新未拆。','旋轉拍賣商品，標價100元。全新未拆封，','旋轉拍賣商品，標價100元。全新未使用。','旋轉拍賣商品，標價100元。全新（賣家標示）。','旋轉拍賣商品，標價100元。全新，從未使用，無瑕疵。',
 '露天直購商品，標價95元。商品狀況：全新，花朵設計。','露天直購商品，標價120元。物品狀況：全新；',
])('finds 全新 where a collected description states the condition: %s',description=>expect(said(description+NOTE)).toBe('NEW'));
test.each(['旋轉拍賣商品，標價480元。幾乎全新。','露天直購商品，標價200元。近全新，','旋轉拍賣商品，標價200元。二手，幾乎全新。','露天直購商品，標價60元。書況A：近全新。','旋轉拍賣商品，標價200元。附全新電池。','旋轉拍賣商品，標價200元。部分全新。',
 '旋轉拍賣商品，標價200元。原價全新1200元。','旋轉拍賣商品，標價200元。非全新。','露天直購商品，標價268元。全新但有拆封、無原包裝。','旋轉拍賣商品，標價350元。全新有瑕，掉漆。','旋轉拍賣商品，標價250元。全新未穿，僅下水洗過。',
 '露天直購商品，標價150元。USED。標題稱全新未拆、標準欄稱使用不到一週。','蝦皮賣場商品，標價100元。賣家未明寫全新或二手品況。','旋轉拍賣商品，可議。全新。','全新，附吊牌。','露天直購商品，標價100元。片況全新。',
 // each of these states 全新 in the right place and then takes it back
 ...['另有一件二手','使用過一次','僅試穿','包裝有瑕疵','九成新','試聽無抹音','照片為賣家實穿照','穿一洗一','曾試寫過','內頁有少量鉛筆寫劃標註','和新的一樣','與底座已斷開','有小磕碰','邊角有擦白','外盒為二次封膠','其中一個拆盒','個人收藏約30年','正版卡況良好','附全新電池'].map(end=>'旋轉拍賣商品，標價100元。全新，'+end+'。'),
])('keeps every other description out: %s',description=>expect(said(description+NOTE)).toBe('UNKNOWN'));
test('reads the description only for a public source, and never against its name or a recorded condition',()=>{
 const text='旋轉拍賣商品，標價100元。全新。'+NOTE;
 for(const title of ['外套 幾乎全新','二手外套','九成新外套','附全新電池的相機','電子琴（展示品特價出清）','早期家有賤狗娃娃','盲盒公仔 已拆'])expect(said(text,title)).toBe('UNKNOWN');
 expect(said(text,'盲盒公仔 未拆盒')).toBe('NEW');
 for(const kind of ['listing','external'])expect(said(text,'長尾夾',kind)).toBe('UNKNOWN');
 for(const condition of ['USED','NEW'] as const)expect(filterCondition({condition,title:'長尾夾',description:text,kind:'source'})).toBe(condition);
 const item={kind:'source',title:'長尾夾',description:text,condition:'UNKNOWN',price:100,currency:'TWD',priceUnitVerified:true} as unknown as DiscoveryProduct;
 expect(saysNew(item)).toBe(true);expect(item.condition).toBe('UNKNOWN');expect(eligible(item)).toBe(false);
});
