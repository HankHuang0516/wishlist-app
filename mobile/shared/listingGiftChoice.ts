// 刊登好物的「贈物」選項（Hank 2026-12-05 從效果圖選了「新舊狀態多一個贈物」）。
// 贈物不是新的資料欄位：售價剛好 0 就是贈物（伺服器 discoveryCatalog.ts 的 givenAway 會把它放進贈物專區）。
// 新舊狀態照舊存二手或全新，畫面上多一個「贈物」可以選：選了售價變 0、售價欄不能改；
// 從贈物換回二手或全新，售價清空讓賣家重填。網站與 App 共用這幾條規則。
export type ListingCondition = 'NEW' | 'USED';
export type ConditionChoice = ListingCondition | 'GIFT';
export const GIFT_CHOICE_LABEL = '贈物（免費送）';
export const GIFT_PRICE_TEXT = '免費贈送';

/** A price the seller wrote as nothing at all: 0, 0.0 or 0.00. */
export const giftPrice = (price: string) => /^0+(?:\.0{1,2})?$/.test(price.trim());

/** What the condition choice shows: 贈物 when the price gives the item away, otherwise 二手 or 全新. */
export const conditionChoice = (form: { condition: ListingCondition; price: string }): ConditionChoice =>
  giftPrice(form.price) ? 'GIFT' : form.condition;

/** The form after the seller picks 二手, 全新 or 贈物. The stored condition never becomes GIFT. */
export function chooseCondition<T extends { condition: ListingCondition; price: string }>(form: T, choice: ConditionChoice): T {
  if (choice === 'GIFT') return { ...form, price: '0' };
  return { ...form, condition: choice, price: giftPrice(form.price) ? '' : form.price };
}

export const isConditionChoice = (value: unknown): value is ConditionChoice => value === 'NEW' || value === 'USED' || value === 'GIFT';
