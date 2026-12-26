import { getDisplayLocale } from '../utils/localization';
import type { ContactRouting } from './sourceLeadData';

const english = {
  '到{site}看原文': 'View post on {en}',
  '到{site}看原賣場': 'View listing on {en}',
  '到原網站看': 'View on the original site',
  '看原賣場': 'View listing',
  '看原文': 'View post',
  '外部來源商品': 'External-source item',
  '庫存待確認': 'Stock unconfirmed',
  '原文價格資訊': 'Price from the original post',
  '價格、現貨與交易條件請以原賣家確認為準。': 'Confirm the price, availability and transaction terms with the original seller.',
  '商品照片': 'Item photos',
  '地點資訊': 'Location information',
  '不是商品或賣家所在地。': 'Not the item or seller location.',
  '來源資訊': 'Source information',
  '透過 Wishlist AI 詢問': 'Ask through Wishlist AI',
  '請 Wishlist AI 代問': 'Ask Wishlist AI to inquire',
  '代問不會下訂或付款。': 'An inquiry does not place an order or make a payment.',
  '目前沒有可顯示的商品圖片': 'No item image is available',
  '圖片暫時無法載入': 'The image could not be loaded',
  '圖片載入中…': 'Loading image…',
  '這張照片現在打不開，可以到原網站看。': 'This photo is not opening right now. You can see it on the original site.',
  '第 {index} 張，共 {count} 張': 'Photo {index} of {count}',
  '上一張來源照片': 'Previous source image',
  '下一張來源照片': 'Next source image',
  '上一張': 'Previous',
  '下一張': 'Next',
  '原始照片順序': 'Original image order',
  '查看第{index}張來源照片': 'View source image {index}',
  '外部來源 · 庫存與交易待確認': 'External source · stock and transaction terms unconfirmed',
  '外部來源 · 庫存待確認': 'External source · stock unconfirmed',
  '{count} 筆來源線索；不是已確認在售商品。': '{count} source leads; these are not confirmed available items.',
  '目前篩選條件不能由來源線索驗證，來源層未列入。': 'Source leads cannot verify the current filters and are excluded.',
  '外部來源 · Wishlist AI代問，非站內賣家；庫存與交易待確認。': 'External source · inquiries handled by Wishlist AI, not an in-app seller; stock and transaction terms unconfirmed.',
  '賣家的聯絡方式還在確認。': 'We are still confirming how to reach the seller.',
  '賣家的聯絡方式已確認，每次轉達前還會再確認一次。': 'We know how to reach the seller, and check again before passing on each message.',
  '這是從公開的 Facebook 社團貼文整理的，不是賣家自己刊登。有沒有貨，請以原貼文為準。': 'Compiled from a public Facebook group post, not listed here by the seller. Check the original post for availability.',
  '這是從公開的 Dcard 看板貼文整理的，不是賣家自己刊登。有沒有貨，請以原貼文為準。': 'Compiled from a public Dcard post, not listed here by the seller. Check the original post for availability.',
  '這是從公開的 Threads 串文整理的，不是賣家自己刊登。有沒有貨，請以原串文為準。': 'Compiled from a public Threads post, not listed here by the seller. Check the original post for availability.',
  '聯絡賣家': 'Contact seller',
  '附近二手商品地圖': 'Second-hand items near you',
  '這些是別的網站上的商品，有沒有貨、在哪裡面交，請先問賣家。': 'These items are listed on other websites. Ask the seller first whether they are still available and where to meet.',
  '{count} 件商品，分布在 {points} 個地點': '{count} items in {points} places',
  '讀取中…': 'Loading…',
  '商品還沒讀到。': 'The items have not loaded.',
  '商品清單沒有讀完，已暫停自動更新；不代表沒有商品，請按下面的按鈕重新讀取。': 'The item list did not finish loading and automatic updates are paused. This does not mean there are no items. Use the button below to reload.',
  '重新讀取商品': 'Reload items',
  '{seconds} 秒後可再試。': 'Try again in {seconds}s.',
  '台灣二手商品地圖': 'Map of second-hand items in Taiwan',
  'OpenStreetMap 台灣地圖': 'OpenStreetMap map of Taiwan',
  '二手商品的大概位置': 'Approximate item locations',
  '{count}件': '{count} items',
  '地圖上的點只是大概位置，不是取貨地點。': 'The points on the map are approximate, not pickup places.',
  '商品清單': 'Item list',
  '載入更多商品（已顯示 {shown}／{total} 件）': 'Load more items (showing {shown} of {total})',
  '讀取更多商品中…': 'Loading more items…',
  '查看 {title}': 'View {title}',
  '選擇商品': 'Choose an item',
  '概略位置，非取貨點': 'Approximate location, not a pickup point',
  '賣家沒寫地區，能不能寄送、在哪面交請先問賣家': 'The seller gave no area. Ask the seller first about shipping and where to meet',
  '公共面交點': 'Public meetup point',
  '，非現貨所在地': ', not the stock location',
  '商品說明': 'Item description',
  '查看原始來源': 'View original source',
} as const;

export type SourceLeadCopyKey = keyof typeof english;
export function sourceLeadText(key: SourceLeadCopyKey, values: Record<string, string | number> = {}) {
  return (getDisplayLocale().startsWith('zh') ? key : english[key]).replace(/\{([a-zA-Z]+)\}/g,
    (match, field: string) => values[field] === undefined ? match : String(values[field]));
}

const isOurs = (value: string): value is SourceLeadCopyKey => Object.prototype.hasOwnProperty.call(english, value);
/** Our own sentence in the reader's language. A text somebody recorded (a source's own words, a reviewer's reason) stays as it is. */
export const sourceLeadNotice = (value: string) => isOurs(value) ? sourceLeadText(value) : value;
export const sourceLeadRoutingReason = (routing?: ContactRouting) => sourceLeadNotice(routing?.reason || '賣家的聯絡方式還在確認。');
