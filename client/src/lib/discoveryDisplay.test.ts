import {describe,expect,it} from 'vitest';
import {productCondition,productPrice} from './discovery';

// #1027 display only: title-stated 全新 / 每件價格 show when the structured fields say unknown / 未標價.
describe('探索最新上架顯示修正 (#1027)',()=>{
  it('UNKNOWN＋名稱含全新 → 全新',()=>{
    localStorage.setItem('user-locale','zh-TW');
    for(const title of ['伊萊克斯吸塵器全新未拆','adidas 絲絨長袖粉色L全新','Kinyo蛋蒸鍋全新','16吋吸排風扇全新無盒'])
      expect(productCondition({condition:'UNKNOWN',title})).toBe('全新');
  });
  it('邊界：近全新／九成新不算全新',()=>{
    localStorage.setItem('user-locale','zh-TW');
    expect(productCondition({condition:'UNKNOWN',title:'近全新冰點二手冷氣'})).toBe('狀況待確認');
    expect(productCondition({condition:'UNKNOWN',title:'九成新外套'})).toBe('狀況待確認');
    expect(productCondition({condition:'UNKNOWN',title:'近全新，另有全新配件'})).toBe('狀況待確認');
    expect(productCondition({condition:'UNKNOWN',title:'二手衣物'})).toBe('狀況待確認');
  });
  it('邊界：否定說法非全新／不是全新／並非全新不算全新',()=>{
    localStorage.setItem('user-locale','zh-TW');
    expect(productCondition({condition:'UNKNOWN',title:'非全新，功能正常'})).toBe('狀況待確認');
    expect(productCondition({condition:'UNKNOWN',title:'不是全新品，請勿誤會'})).toBe('狀況待確認');
    expect(productCondition({condition:'UNKNOWN',title:'並非全新，有使用痕跡'})).toBe('狀況待確認');
    expect(productCondition({condition:'UNKNOWN',title:'非全新主機，附全新配件'})).toBe('狀況待確認');
    expect(productCondition({condition:'UNKNOWN',title:'全新未拆'})).toBe('全新');
  });
  it('邊界：名稱沒有明白說全新就維持狀況待確認（正式站實例與同類）',()=>{
    localStorage.setItem('user-locale','zh-TW');
    for(const title of ['墨鏡 幾乎全新','萬能快煮鍋（幾乎全新）','白色針織棉紗點膠防滑工作手套 幾乎全新','幾乎全新 switch','接近全新的嬰兒車',
      '準全新機車','類全新 iPhone','99%全新 筆電','九成全新 包包','二手近全新/全新吊牌','二手衣 吊牌全新','中古相機 附全新電池','跟全新一樣的外套',
      '完全新手也能用的吉他','兒童安全新款座椅','全新竹可面交 書櫃','全新北市面交 沙發','全新度很高的鞋',
      '全新近新女裝外套套裝10件整批每件100元','95新 Switch 附全新保護貼','極新球鞋 附全新鞋盒'])
      expect(productCondition({condition:'UNKNOWN',title})).toBe('狀況待確認');
    for(const title of ['MK專櫃真皮包全新附提袋','全新北歐風邊桌','全新手機殼','❮全新❯台灣筋膜球','無印良品床頭板全新未拆封','泰國PONY微笑包中全新'])
      expect(productCondition({condition:'UNKNOWN',title})).toBe('全新');
  });
  it('已知狀況優先於名稱，不被改寫',()=>{
    localStorage.setItem('user-locale','zh-TW');
    expect(productCondition({condition:'NEW',title:'全新毛衣'})).toBe('全新');
    expect(productCondition({condition:'USED',title:'號稱全新二手冷氣'})).toBe('二手');
  });
  it('邊界：全新講的是配件、零件、贈品，或新舊混賣、另有說明不是全新 → 狀況待確認（正式站實例與同類）',()=>{
    localStorage.setItem('user-locale','zh-TW');
    for(const title of ['Casio 卡西歐 Z500 故障 目前開不了機 附全新電池與充電倉','正負零 ±0 無線吸塵器 使用約2年 附全新濾芯','Whoo 后 氣墊 色號21 試用一次 附全新補充氣墊',
      'iPhone X 64GB 銀色 更換全新電池','AirPods 3（已更換全新電池）','日立65電動鏈（已換全新馬達芯）','SAMSUNG Galaxy A32（附全新防摔殼）',
      'Apple 15吋 MacBook Air M4（附贈全新 incase 保護套）','小米空氣清淨機（附全新濾網）','Canon EOS 600D 附全新相機包','韓版手提斜背兩用包（送全新小圓零錢包）',
      '好市多美國製水管30米（全新與使用過各1捆）','寵物圍籬8片活動一組（全新與使用過兩組）','幾乎是全新的推車','差不多全新 烤箱','几乎全新 耳机','九成九新 附全新盒','85新 相機 全新背帶',
      '官方整新機 全新保固','外盒全新 商品有使用痕跡','上衣全新 褲子穿過一次','配件齊全新手適用','保全新制服'])
      expect(productCondition({condition:'UNKNOWN',title})).toBe('狀況待確認');
    // 免費贈送全新品、名稱開頭就是全新的照舊算全新
    for(const title of ['免費贈送全新奶瓶','全新未拆 藍牙耳機','全新 兒童安全新款座椅','✨全新✨ 保溫杯'])
      expect(productCondition({condition:'UNKNOWN',title})).toBe('全新');
  });
  it('邊界：書的版本名、只有部分全新、附幾顆全新耗材 → 狀況待確認；數字和字剛好相連的照舊全新（正式站實例與同類）',()=>{
    localStorage.setItem('user-locale','zh-TW');
    for(const title of ['超負荷系統重訓全書：老派訓練的全新應用','心智圖超簡單【全新增訂版】','脫家者：遇見全新的自己','土星：從新觀點看老惡魔【全新修訂版】',
      '帶著智慧型手機闖蕩異世界 1-23冊（13-23全新）','怕痛的我，把防禦力點滿就對了 1-10冊（8-10全新）','BRITA Marella濾水壺＋4顆全新MAXTRA PRO濾芯','圓形小鏡子 2 個（一全新一拆封）',
      'Hex 2號爪（使用不到兩個月，原始防甩片未拆，贈全新6個蜂巢爪套）','9成9全新 耳機'])
      expect(productCondition({condition:'UNKNOWN',title})).toBe('狀況待確認');
    for(const title of ['iPhone 12手機殼 全新','Switch 2手把 全新未拆','Samsung A55新機 全新未拆','65新款電視 全新未拆','馬克杯 2個 全新'])
      expect(productCondition({condition:'UNKNOWN',title})).toBe('全新');
  });
  it('邊界：名稱有兩個以上每件價格、原價、其他範圍符號或太大的數字 → 照舊未標價',()=>{
    localStorage.setItem('user-locale','zh-TW');
    for(const title of ['手作飾品多款（五色線每件55元、蠟線每件65元；出清每件100元）','上衣每件80元 褲子每件120元','買10件每件80元 單買每件100元','原價每件1200元 特價500',
      '專櫃每件3000元 現在每件500元','每件80元〜200元','每件80元或100元','每件80元、100元、150元','每件$80/$100/$150','每件50,100元','每件1,2,3元','每件80元以下','每件100元有找',
      '每件$10美金','每件60元運費','每件100元訂金','每件80元up','每件80元+'])
      expect(productPrice({price:null,currency:null,priceText:'未標價',title})).toBe('未標價');
    expect(productPrice({price:null,currency:null,priceText:'未標價',title:'每件80元/件'})).toBe('每件 NT$ 80');
    expect(productPrice({price:null,currency:null,priceText:'未標價',title:'3件100 每件35元'})).toBe('每件 NT$ 35');
    expect(productPrice({price:null,currency:null,priceText:'未標價',title:'每件＄80'})).toBe('每件 NT$ 80');
  });
  it('未標價＋名稱每件價格 → 顯示每件價格',()=>{
    localStorage.setItem('user-locale','zh-TW');
    expect(productPrice({price:null,currency:null,priceText:'未標價',title:'防風保暖外套5款出清（每件300元）'})).toBe('每件 NT$ 300');
    expect(productPrice({price:null,currency:null,priceText:'',title:'出清 每件 1,200 元'})).toBe('每件 NT$ 1,200');
  });
  it('邊界：名稱的每件不是單一價格就照舊未標價（正式站實例與同類）',()=>{
    localStorage.setItem('user-locale','zh-TW');
    for(const title of ['二手衣9件整批每件80至200元價格如照片說明','童裝每件5折','餅乾每件3入','布料每件2公尺','每件300~500元都有','每件300元起',
      '每件$300元起','每件80-200元','衣服每件,褲子每條都便宜','買越多越便宜 每件100 三件250','每件原價1200 現在便宜賣','每件0元'])
      expect(productPrice({price:null,currency:null,priceText:'未標價',title})).toBe('未標價');
    expect(productPrice({price:null,currency:null,priceText:'未標價',title:'每件$250'})).toBe('每件 NT$ 250');
    expect(productPrice({price:null,currency:null,priceText:'未標價',title:'每件NT$1,200'})).toBe('每件 NT$ 1,200');
    expect(productPrice({price:null,currency:null,priceText:'未標價',title:'每件 99.5 元'})).toBe('每件 NT$ 99.5');
    expect(productPrice({price:null,currency:null,priceText:'未標價',title:'每件300塊'})).toBe('每件 NT$ 300');
    expect(productPrice({price:null,currency:null,priceText:'未標價',title:'全新近新女裝外套套裝10件整批每件100元'})).toBe('每件 NT$ 100');
    expect(productCondition({condition:'UNKNOWN',title:'iPhone 15新品 全新未拆'})).toBe('全新');
  });
  it('負控：有結構化價格或真價格文字時不看名稱；無每件價格照舊',()=>{
    localStorage.setItem('user-locale','zh-TW');
    expect(productPrice({price:500,currency:'TWD',priceText:'未標價',title:'外套（每件300元）'})).toBe('NT$ 500');
    expect(productPrice({price:null,currency:null,priceText:'私訊詢價',title:'外套（每件300元）'})).toBe('私訊詢價');
    expect(productPrice({price:null,currency:null,priceText:'未標價',title:'外套5款出清'})).toBe('未標價');
    expect(productPrice({price:0,currency:'TWD',priceText:'免費贈送',title:'贈送（每件300元）'})).toBe('免費贈送');
  });
});

describe('a collected description that opens with 全新',()=>{
  const p={condition:'UNKNOWN' as const,kind:'source' as const,title:'布丁狗長尾夾'};
  it('is labelled the way the filter finds it',()=>{
    expect(productCondition({...p,description:'旋轉拍賣商品，標價169元。全新，附吊牌。照片為賣家實拍。'})).toBe('全新');
    expect(productCondition({...p,description:'旋轉拍賣商品，標價169元。幾乎全新。照片為賣家實拍。'})).toBe('狀況待確認');
    expect(productCondition({...p,title:'二手長尾夾',description:'旋轉拍賣商品，標價169元。全新。'})).toBe('狀況待確認');
    expect(productCondition({...p,kind:'listing',description:'旋轉拍賣商品，標價169元。全新。'})).toBe('狀況待確認');
  });
});
