# Wishlist SEO + RSI

每個公開商品都有穩定獨立頁面，伺服器端在第一份 HTML 直接輸出商品名、
價格、圖片、canonical、og/Twitter 與 JSON-LD Product，不執行 JavaScript
的搜尋引擎與 AI 爬蟲（GPTBot、ClaudeBot、PerplexityBot、Googlebot、
Bingbot）都讀得到。私人願望清單與會員資料不進公開頁、不進 sitemap。

- 會員商品：`/listings/<id>`（canonical 不帶 `?v=`）
- 來源/夥伴商品：`/products/<kind>/<id>`
- `/sitemap.xml` 是 sitemap index；`/sitemaps/pages.xml` 放首頁與列表頁，
  `/sitemaps/products-<n>.xml` 每片 10,000 件，涵蓋全部公開商品。
- sitemap 與商品頁讀同一個公開目錄範圍（與 `/api/discovery` 相同）：
  商品新增即進 sitemap，已售出/過期/移除即離開 sitemap、商品頁回 404，
  不需要另外的更新步驟。分片快取 1 小時。
- `/robots.txt` 放行公開頁並宣告 `Sitemap:`；`/llms.txt` 給 AI 爬蟲入口。
- `/explore` 有自己的 title/meta/canonical 與爬蟲可跟的商品連結。

## 每日量測（RSI）

```sh
node scripts/seo-rsi-check.cjs https://wishlist.eclawbot.com
```

輸出 JSON 一行（`total`、`sitemapProducts`、`shards`、`checked`、`bad`），
`bad > 0` 時 exit 1。量測成本：sitemap index＋每片各讀一次計數
（約 88k 商品＝9 片），商品頁只抽查每片首/中/尾共至多 30 頁，
不全抓 88k 頁；全數對帳靠 sitemap 商品數 vs `/api/discovery` total。
每日跑一次（併入每日回歸清單），bad 比前一天多就開卡/掛卡通知負責人。
修前回放（2026-12-30 正式站）：bad=5、exit 1（無 Sitemap 行、llms.txt
與 sitemap.xml 皆 SPA 空殼、sitemap 商品數 0 vs total 88369、explore
無 canonical/商品連結）。

## 載入前畫面與疑似詐騙

爬蟲內容放在 `#root`，買家在 JS 載好前也會看到，所以它帶接近正式商品頁
的 inline 樣式（白卡、max-width 768px、標題 24–30px、價格藍字 24px、
照片限寬且最高 480px、不橫向捲動），React 載入後整頁替換不大幅跳動。

疑似詐騙黑名單商品：頁面保留並標「疑似詐騙」（title、h1 前綴、警告），
但加 `noindex, nofollow`、不輸出 Product JSON-LD、og:type 改 website，
且不進 sitemap（黑名單判定是讀取時重算，sitemap 產出時逐筆排除）。
