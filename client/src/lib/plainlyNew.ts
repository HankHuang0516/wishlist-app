// The server's copy (server/src/lib/plainlyNew.ts) filters by this rule and the web client labels by it, so the two
// files must stay identical; plainlyNew.test.ts on the server compares them.
// The title does not plainly say the product itself is 全新. Showing 狀況待確認 for a product that is new only misses a
// label; showing 全新 for one that is not misleads a buyer — so every doubtful wording counts as not plainly new:
const NOT_PLAINLY_NEW=new RegExp([
  // a qualifier or a negation before 全新, with at most one filler word between (幾乎全新, 幾乎是全新, 準全新, 99%全新, 非全新)
  '(?:幾乎|几乎|幾近|接近|將近|近乎|並非|不是|不算|差不多|快要|彷彿|堪稱|媲美|[近準准類类約像似如同跟和與半非不成算趴%％~～])\\s*(?:是|都|於|完全)?\\s*全新',
  // 全新 describes an accessory, a part or a free gift, not the product (附全新電池, 更換全新電池, 已換全新馬達芯, （送全新零錢包）)
  '(?:附贈|附送|加贈|加送|另贈|另送|再送|還送|[附含換配])[^\\s，,、；;。（）()｜|／/]{0,6}全新|[（(]\\s*[贈送][^\\s，,、；;。（）()｜|／/]{0,6}全新',
  // a lot that mixes new and used (全新與使用過各1捆)
  '全新\\s*(?:與|和|跟|及|或|、|&|＆|\\+|＋|/|／)\\s*(?:使用過|用過|二手|舊|近全新)|部分全新|有全新也有',
  // the edition or the title of a book, not its condition (全新增訂版, 遇見全新的自己)
  '全新(?:增訂|修訂|編寫|改版|版)|的全新|全新的[^\\s!！]',
  // only some of the lot is new (1-23冊（13-23全新）, 一全新一拆封), or N new parts come with it (濾水壺＋4顆全新濾芯, 贈全新爪套)
  '\\d\\s*[-–~～至到]\\s*\\d+\\s*冊?\\s*全新|[一1]\\s*全新\\s*[一1]',
  '[\\d一二兩三四五六七八九十幾]\\s*[個件顆組本冊雙張支條隻台入片包瓶罐盒]\\s*全新(?=[^\\s，,、；;。（）()｜|／/!！])',
  '(?:^|[\\s，,、；;。｜|／/])[贈送][^\\s，,、；;。（）()｜|／/]{0,6}全新',
  // another wording already says it is not new (近全新主機 附全新配件, 全新近新整批, 故障 … 附全新電池, 使用約2年)
  '全新度|成新|近新|極新|很新|整新|福利品|二手|(?:^|\\D)2手(?![機把錶])|中古|故障|使用過|用過|穿過|試用|使用痕跡|使用約|已使用|舊的|like\\s*new',
  '(?:^|\\D)[5-9]\\d(?:\\.\\d)?新(?![機款])|成\\d全新|[一二三四五六七八九]成[一二三四五六七八九半]?新|\\d成\\d?新|[九八七][五〇零]新',
].join('|'),'i');
// 全新 that is only two neighbouring characters of other words: 完全新手, 安全新款, 齊全新手, 保全新制服, 全新竹, 全新北市
// (but 全新北歐風 is 全新).
const NEW_INSIDE_OTHER_WORDS=/[完安健齊保]全新|全新(?:竹|莊|營|北(?!歐))/g;
/** The product's own name plainly says it is 全新. */
export function plainlyNew(title:string){return !NOT_PLAINLY_NEW.test(title)&&title.replace(NEW_INSIDE_OTHER_WORDS,'').includes('全新');}

// Many collected products say it in the description only, always in one place: right after the asking price
// (「旋轉拍賣商品，標價520元。全新，附吊牌。」, 「…標價95元。商品狀況：全新未使用。」). Only that place is read, and only when 全新 is the
// whole statement: 近全新, 幾乎全新, 全新但有拆封 and 附全新電池 do not fit it.
const DESCRIPTION_SAYS_NEW=/^[^。]{0,40}標價\s*(?:NT\$\s*)?\d[\d,.]*元。(?:(?:商品|物品)狀況：)?全新(?:品|未使用過?|未拆(?:封|袋|膜|盒)?|未開封)?(?=[。，；、（(])/;
// Wordings that hold a word below without saying anything against 全新; the first is the collector's own closing note.
const HARMLESS=/商品所在地僅為來源標示|(?:未|沒|無|尚未|從未|沒有|未曾)(?:經)?(?:拆封|拆袋|拆膜|拆盒|拆|開封|使用過?|用過|穿過)|無瑕疵?/g;
// Anything else in the description that could mean opened, tried, worn, kept for years, damaged or only partly new. The
// list is wide on purpose: a miss leaves 狀況待確認, which is what the product showed before.
const DOUBT=new RegExp([
  '拆|開封|開盒|打開|使用|用了|過|曾|試[用穿戴吃喝裝機聽]|測試|開機|啟用|穿|洗|下水|戴了|上身|組裝|擺|確認款|確認內',
  '二手|2手|中古|USED|舊|老|早期|久|平時|收藏|閒置|長期|多年|陳年|年前|存放|保存(?!期)|儲存|品相|外觀|現狀|成新|近新|近乎|接近|幾乎|成色|品況|書況|盒況|況良|狀態|狀況(?!：全新)',
  '瑕|污|汙|髒|刮|磨|損|痕|裂|斑|黃|褪|掉漆|脫|鏽|銹|皺|翹|沾|氧化|受潮|小傷|撕|剪|差|故障|維修|修補|修復|不良|缺|丟失|不完整|已換|擦|磕|碰|破|斷|碎|暈染|黑點|有點|不美觀|不好看|少量|變形|鉛筆|二次',
  '部分|部份|其中|其餘|除了|另有|各[1一]|僅|但|不過|惟|然而|稍|略|微|些許|少許|展示|陳列|樣品|福利|整新|翻新|不一致|存疑|疑似|一樣|基本|樣板|開發中',
].join('|'),'i');
// The same in a name, without the everyday words a name is full of (黃色, 不鏽鋼, 老虎, 展示架).
const NAME_DOUBT=/展示品|早期|樣品|拆盒|拆袋|拆擺|已拆|瑕/;
function descriptionSaysNew(title:string,description:string){
  return DESCRIPTION_SAYS_NEW.test(description)&&!NOT_PLAINLY_NEW.test(title)&&!title.includes('全新')&&!NAME_DOUBT.test(title.replace(HARMLESS,''))
    &&!NOT_PLAINLY_NEW.test(description)&&!DOUBT.test(description.replace(HARMLESS,''));
}
/** The product is shown as 全新 and found by the 全新 filter although no condition was recorded: its name says so, or,
 *  for a public source whose name says nothing about it, the start of its description does. */
export function saysNew(p:{title?:string|null;kind?:string;description?:string|null}){
  const title=p.title??'';
  return plainlyNew(title)||p.kind==='source'&&descriptionSaysNew(title,p.description??'');
}
