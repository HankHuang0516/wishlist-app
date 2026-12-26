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
