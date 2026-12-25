import {describe,expect,it} from 'vitest';
import {productCondition,productPrice} from './discovery';

// #1027 display only: title-stated 全新 / 每件價格 show when the structured fields say unknown / 未標價.
describe('探索最新上架顯示修正 (#1027)',()=>{
  it('UNKNOWN＋名稱含全新 → 全新（賣家說的）',()=>{
    localStorage.setItem('user-locale','zh-TW');
    for(const title of ['伊萊克斯吸塵器全新未拆','adidas 絲絨長袖粉色L全新','Kinyo蛋蒸鍋全新','16吋吸排風扇全新無盒'])
      expect(productCondition({condition:'UNKNOWN',title})).toBe('全新（賣家說的）');
  });
  it('邊界：近全新／九成新不算全新',()=>{
    localStorage.setItem('user-locale','zh-TW');
    expect(productCondition({condition:'UNKNOWN',title:'近全新冰點二手冷氣'})).toBe('狀況待確認');
    expect(productCondition({condition:'UNKNOWN',title:'九成新外套'})).toBe('狀況待確認');
    expect(productCondition({condition:'UNKNOWN',title:'近全新，另有全新配件'})).toBe('全新（賣家說的）');
    expect(productCondition({condition:'UNKNOWN',title:'二手衣物'})).toBe('狀況待確認');
  });
  it('邊界：否定說法非全新／不是全新／並非全新不算全新',()=>{
    localStorage.setItem('user-locale','zh-TW');
    expect(productCondition({condition:'UNKNOWN',title:'非全新，功能正常'})).toBe('狀況待確認');
    expect(productCondition({condition:'UNKNOWN',title:'不是全新品，請勿誤會'})).toBe('狀況待確認');
    expect(productCondition({condition:'UNKNOWN',title:'並非全新，有使用痕跡'})).toBe('狀況待確認');
    expect(productCondition({condition:'UNKNOWN',title:'非全新主機，附全新配件'})).toBe('全新（賣家說的）');
    expect(productCondition({condition:'UNKNOWN',title:'全新未拆'})).toBe('全新（賣家說的）');
  });
  it('已知狀況優先於名稱，不被改寫',()=>{
    localStorage.setItem('user-locale','zh-TW');
    expect(productCondition({condition:'NEW',title:'全新毛衣'})).toBe('全新');
    expect(productCondition({condition:'USED',title:'號稱全新二手冷氣'})).toBe('二手');
  });
  it('未標價＋名稱每件價格 → 顯示每件價格',()=>{
    localStorage.setItem('user-locale','zh-TW');
    expect(productPrice({price:null,currency:null,priceText:'未標價',title:'防風保暖外套5款出清（每件300元）'})).toBe('每件 NT$ 300');
    expect(productPrice({price:null,currency:null,priceText:'',title:'出清 每件 1,200 元'})).toBe('每件 NT$ 1,200');
  });
  it('負控：有結構化價格或真價格文字時不看名稱；無每件價格照舊',()=>{
    localStorage.setItem('user-locale','zh-TW');
    expect(productPrice({price:500,currency:'TWD',priceText:'未標價',title:'外套（每件300元）'})).toBe('NT$ 500');
    expect(productPrice({price:null,currency:null,priceText:'私訊詢價',title:'外套（每件300元）'})).toBe('私訊詢價');
    expect(productPrice({price:null,currency:null,priceText:'未標價',title:'外套5款出清'})).toBe('未標價');
    expect(productPrice({price:0,currency:'TWD',priceText:'免費贈送',title:'贈送（每件300元）'})).toBe('免費贈送');
  });
});
