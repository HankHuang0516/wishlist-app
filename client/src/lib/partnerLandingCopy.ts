import { getDisplayLocale } from '../utils/localization';

// What this page says is what is done (2026-12-25): items are gathered from public pages, each links to its original, and a person takes an
// item down when its owner asks (POST /api/source-lead-admin/:id/withdraw). Change the wording when the practice changes, not before.
const english = {
  'EClaw 合作名片': 'EClaw partnership contact card',
  'Wishlist.AI 的 Hank': 'Hank at Wishlist.AI',
  '供給合作｜Wishlist.ai': 'Supply partnerships | Wishlist.ai',
  '給店家和賣家': 'For shops and sellers',
  '讓好物，遇見正在尋找它的人。': 'Help good things find the people looking for them.',
  '站上有會員自己刊登的商品，也有我們從蝦皮、露天、旋轉拍賣、Facebook、Threads、Dcard 等網站整理來的二手商品。': 'Some items here are listed by members. Others are second-hand items we gather from sites such as Shopee, Ruten, Carousell, Facebook, Threads and Dcard.',
  '查看合作方式': 'Explore the process',
  '聯絡 Wishlist.ai': 'Contact Wishlist.ai',
  '從其他網站整理來的商品，我們不是這些商品的賣家，也不收款。': 'We are not the seller of items gathered from other sites, and we do not take payment for them.',
  '我們怎麼做': 'How we work',
  '整理公開的商品資訊': 'We gather public item information',
  '我們整理公開頁面上的商品名稱、價格、照片、地區和簡短說明，讓想找東西的人搜尋得到。': 'We gather the name, price, photos, area and a short description from public pages, so that people looking for something can find it.',
  '每件都附原文連結': 'Every item links to its original',
  '買賣在原本的網站進行。買家有問題時，我們可能會用自己的帳號，到您的賣場或貼文幫他問。': 'Buying and selling happen on the original site. When a buyer has a question, we may ask it for them from our own account on your shop page or post.',
  '您要求撤下，我們就撤下': 'Ask us, and we take it down',
  '不用註冊，也不收費。查到商品已經賣掉，或原文已經不在，我們也會撤下。': 'No account and no fee. We also take an item down when we find that it has been sold or that its original page is gone.',
  '想撤下商品': 'Have an item taken down',
  '01 準備商品連結。': '01 Have the item link ready.',
  'Wishlist 的網址，或您賣場、貼文的網址都可以。商品很多時，寫平台和店名就好。': 'The Wishlist address, or the address of your shop page or post. For many items, the site and your shop name are enough.',
  '02 告訴我們。': '02 Tell us.',
  '到支援頁按「開啟意見回饋」，留下回覆用的 Email；也可以寄信到這一頁最下面的信箱。': 'Press “Contact support” on the support page and leave an email for the reply, or write to the address at the bottom of this page.',
  '03 我們撤下並回信。': '03 We take it down and reply.',
  '由人處理，需要一點時間。': 'A person does this, so it takes a little while.',
  '到支援頁': 'Go to the support page',
  '想自己提供商品': 'Supply items yourself',
  '您可以註冊帳號，自己在 Wishlist.ai 刊登商品。': 'You can create an account and list items on Wishlist.ai yourself.',
  '商品很多，想用檔案或 API 提供，請填合作表單，我們用 Email 跟您談。': 'If you have many items and would like to send a file or use an API, fill in the partnership form and we will discuss it by email.',
  '不需要提供賣場密碼。我們不保證流量或成交。': 'We never need your shop password. We do not guarantee traffic or sales.',
  '想跟我們談': 'Talk to us',
  '寫下店名、聯絡人和您想怎麼合作，我們用 Email 回覆。': 'Tell us the name of your shop, who to contact and what you have in mind. We reply by email.',
  '提出合作意向': 'Submit a partnership inquiry',
} as const;

export function partnerLandingText(key: keyof typeof english) {
  return getDisplayLocale().startsWith('zh') ? key : english[key];
}
