import { expect, it } from 'vitest';
import { sourceDescription } from './sourceDescription';

// Shapes read from the public catalogue on 2026-12-24.
it.each([
  ['固定售價、單一規格，購買按鈕可見，未獨立驗貨。。照片為賣家提供的本件實拍。面交與庫存須至原賣場確認。', '固定售價、單一規格。照片為賣家提供的本件實拍。面交與庫存須至原賣場確認。'],
  ['單一規格；購買按鈕可見；未獨立驗貨。。照片為賣家提供。', '單一規格。照片為賣家提供。'],
  ['照片為來源商品實拍；未獨立驗貨。面交與庫存須至原賣場確認。', '照片為來源商品實拍。面交與庫存須至原賣場確認。'],
  ['第4張為套組實拍。未獨立驗貨。面交須確認。', '第4張為套組實拍。面交須確認。'],
  ['大型物件宅配運費$1000。未獨立驗貨。。原頁圖庫 9 張。', '大型物件宅配運費$1000。原頁圖庫 9 張。'],
  ['還剩 1 件；未驗貨、庫存未確認。照片為來源商品實拍。', '還剩 1 件。照片為來源商品實拍。'],
  ['未獨立驗貨，附原盒', '附原盒'],
  ['附原盒，未獨立驗貨', '附原盒'],
  ['全新妝前乳，本體如照片。。商品所在地僅為來源標示。', '全新妝前乳，本體如照片。商品所在地僅為來源標示。'],
])('leaves out the collector’s own notes: %s', (stored, shown) => expect(sourceDescription(stored)).toBe(shown));

it.each(['搖桿與按鈕正常；後方按鈕可擺動手臂。', '可先驗貨再付款。', '開盒驗貨過，功能正常……附充電器。', '尺寸 10×20，重 1.5 公斤！！'])('keeps the item’s own words: %s', text => expect(sourceDescription(text)).toBe(text));
