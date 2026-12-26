import {afterEach,beforeEach,describe,it,expect,vi} from 'vitest';
import {render,screen,fireEvent,cleanup} from '@testing-library/react';
import {ListingPhoto,ListingPhotoGallery} from './ListingPhoto';
let originalLocale:string|null;
beforeEach(()=>{originalLocale=localStorage.getItem('user-locale');localStorage.setItem('user-locale','zh-TW')});
afterEach(()=>{cleanup();if(originalLocale===null)localStorage.removeItem('user-locale');else localStorage.setItem('user-locale',originalLocale)});
describe('shared listing photo presentation',()=>{
 it('recognizes a cached image already complete at mount without leaving a loading overlay',()=>{
  const complete=vi.spyOn(HTMLImageElement.prototype,'complete','get').mockReturnValue(true);
  const width=vi.spyOn(HTMLImageElement.prototype,'naturalWidth','get').mockReturnValue(320);
  try{render(<ListingPhoto src="https://example.invalid/cached.jpg" alt="快取實物圖" detail/>);expect(screen.getByRole('img')).toBeVisible();expect(screen.queryByRole('status')).toBeNull();}
  finally{complete.mockRestore();width.mockRestore();}
 });
 it('keeps the marketing disclosure visible through loading and failure, then removes it for a real-photo replacement',()=>{
  const v=render(<ListingPhoto src="https://example.invalid/ai.jpg" alt="行銷圖" marketing/>);
  expect(screen.getByText('AI 行銷示意圖')).toBeVisible();fireEvent.error(screen.getByRole('img'));
  expect(screen.getByText('AI 行銷示意圖')).toBeVisible();expect(screen.getByRole('status')).toHaveTextContent('暫時無法載入');
  localStorage.setItem('user-locale','en-US');v.rerender(<ListingPhoto src="https://example.invalid/ai.jpg" alt="行銷圖" marketing/>);
  expect(screen.getByText('AI marketing illustration')).toBeVisible();
  v.rerender(<ListingPhoto src="https://example.invalid/original.jpg" alt="原圖"/>);
  expect(screen.queryByText('AI marketing illustration')).toBeNull();fireEvent.load(screen.getByRole('img'));
  expect(screen.queryByRole('status')).toBeNull();
 });
 it('reports missing imported media without inventing a permission decision',()=>{render(<ListingPhoto alt="鍋具"/>);expect(screen.queryByRole('img')).toBeNull();expect(screen.getByRole('status').textContent).toContain('沒有可顯示');});
 it('shows loading and network failure, resets for the next item and keeps square cover thumbnails',()=>{const v=render(<ListingPhoto src="https://example.invalid/a.jpg" alt="a"/>);expect(screen.getByRole('status').textContent).toContain('載入中');fireEvent.error(screen.getByRole('img'));expect(screen.queryByRole('img')).toBeNull();expect(screen.getByRole('status').textContent).toContain('暫時無法載入');v.rerender(<ListingPhoto src="https://example.invalid/b.jpg" alt="b"/>);const img=screen.getByRole('img');expect(img.className).toContain('object-cover');fireEvent.load(img);expect(screen.queryByRole('status')).toBeNull();});
 it('preserves original sequence and fits the original detail image without crop',()=>{const photos=[{id:'a',imageUrl:'https://example.invalid/a.jpg',thumbnailUrl:'https://example.invalid/at.jpg',alt:'第一張'},{id:'b',imageUrl:'https://example.invalid/b.jpg',thumbnailUrl:'https://example.invalid/bt.jpg',alt:'第二張'}];render(<ListingPhotoGallery photos={photos} title="鍋具"/>);expect(screen.getAllByRole('img')[0].className).toContain('object-contain');fireEvent.click(screen.getByRole('button',{name:'查看第2張來源照片'}));expect(screen.getAllByRole('img')[0].getAttribute('src')).toBe(photos[1].imageUrl);expect(screen.getByText('第 2 張，共 2 張')).toBeTruthy();fireEvent.click(screen.getByRole('button',{name:'下一張來源照片'}));expect(screen.getAllByRole('img')[0].getAttribute('src')).toBe(photos[0].imageUrl);fireEvent.click(screen.getByRole('button',{name:'上一張來源照片'}));expect(screen.getAllByRole('img')[0].getAttribute('src')).toBe(photos[1].imageUrl);});
 it('says only which photo this is, adds one plain sentence when it does not open, and resets for replacement',()=>{
  const photos=[{id:'a',imageUrl:'https://example.invalid/a.jpg',thumbnailUrl:'https://example.invalid/at.jpg',alt:'第一張'}],failed='這張照片現在打不開，可以到原網站看。';
  const v=render(<ListingPhotoGallery photos={photos} title="鍋具" completeness={{status:'IMPORTED_COMPLETE',sourceCount:1,physicalSourceCount:1,importedCount:1,limit:32}}/>),gallery=v.container.firstElementChild!;
  fireEvent.load(screen.getByRole('img'));expect(v.container).toHaveTextContent(/^第 1 張，共 1 張$/);expect(gallery).toHaveAttribute('data-loaded-photo-count','1');
  v.rerender(<ListingPhotoGallery photos={[{...photos[0],imageUrl:'https://example.invalid/broken.jpg'}]} title="鍋具" completeness={{status:'STALE',sourceCount:1,physicalSourceCount:1,importedCount:1,limit:32}}/>);
  expect(screen.queryByText(failed)).toBeNull();fireEvent.error(screen.getByRole('img'));expect(screen.getByText(failed)).toBeVisible();expect(gallery).toHaveAttribute('data-failed-photo-count','1');
  v.rerender(<ListingPhotoGallery photos={[{...photos[0],imageUrl:'https://example.invalid/replaced.jpg'}]} title="鍋具"/>);expect(screen.queryByText(failed)).toBeNull();
 });


});

it('translates navigation and actual load outcomes while retaining selection, original alts and URLs across languages',()=>{
 localStorage.setItem('user-locale','en-US');const photos=[{id:'a',imageUrl:'https://example.invalid/a.jpg',thumbnailUrl:'https://example.invalid/at.jpg',alt:'原圖 {title} $&'},{id:'b',imageUrl:'https://example.invalid/b.jpg',thumbnailUrl:'https://example.invalid/bt.jpg',alt:'原圖二'}];
 const v=render(<ListingPhotoGallery photos={photos} title="原商品" completeness={{status:'IMPORTED_COMPLETE',sourceCount:2,physicalSourceCount:1,importedCount:2,limit:32}}/>);
 expect(screen.getAllByRole('img')[0]).toHaveAttribute('alt',photos[0].alt);expect(screen.getAllByText('Loading image…')).toHaveLength(3);
 expect(screen.getByText('Photo 1 of 2')).toBeTruthy();
 fireEvent.error(screen.getAllByRole('img')[0]);expect(screen.getByText('This photo is not opening right now. You can see it on the original site.')).toBeTruthy();expect(screen.getByText('The image could not be loaded')).toBeTruthy();
 fireEvent.click(screen.getByRole('button',{name:'Next source image'}));const image=screen.getAllByRole('img')[0];expect(image).toHaveAttribute('src',photos[1].imageUrl);fireEvent.load(image);
 expect(screen.queryByText(/not opening right now/)).toBeNull();expect(screen.getByRole('button',{name:'View source image 2'})).toHaveAttribute('aria-pressed','true');
 localStorage.setItem('user-locale','zh-TW');v.rerender(<ListingPhotoGallery photos={photos} title="原商品" completeness={{status:'IMPORTED_COMPLETE',sourceCount:2,physicalSourceCount:1,importedCount:2,limit:32}}/>);
 expect(screen.getByText('第 2 張，共 2 張')).toBeTruthy();expect(screen.getAllByRole('img')[0]).toHaveAttribute('src',photos[1].imageUrl);
});

it('does not fabricate a source total or available image for a missing original',()=>{
 localStorage.setItem('user-locale','en-US');render(<ListingPhotoGallery photos={[]} title="原商品" completeness={{status:'UNVERIFIED',sourceCount:null,physicalSourceCount:null,importedCount:0,limit:32}}/>);
 expect(screen.getByText('No item image is available')).toBeTruthy();expect(screen.queryByText(/of 0/)).toBeNull();expect(screen.queryByRole('button')).toBeNull();
});
