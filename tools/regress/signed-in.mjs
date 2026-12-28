// What a member does in the store App, answered by this server and read by the App's own checks.
// Only made-up accounts on an isolated server: this signs in, uploads, publishes and sends messages.
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { appModule, need, Report, routeRequests } from './app.mjs';

const [folder, address, connect] = process.argv.slice(2);
const accounts = JSON.parse(process.env.STORE_APP_ACCOUNTS);
routeRequests(address, connect);
const load = name => appModule(folder, name);
const [api, form, upload, managed, search, chat, photo, wish, wishes, discovery, leads, front, session, home, thumb] = await Promise.all(
  ['api', 'listingForm', 'photoUploadRecovery', 'managedListing', 'listingSearch', 'chatData', 'chatPhoto', 'wishManagement', 'wishData', 'discoveryData', 'sourceLeadData', 'storefrontData', 'session', 'homeWishMatches', 'privateListingThumbnail'].map(load));
const sharp = createRequire(new URL('../../server/package.json', import.meta.url))('sharp');
const picture = color => sharp({ create: { width: 640, height: 480, channels: 3, background: color } }).jpeg().toBuffer();
const jpeg = bytes => new Blob([bytes], { type: 'image/jpeg' });
const sha256 = async bytes => Buffer.from(await crypto.subtle.digest('SHA-256', bytes)).toString('hex');
const post = body => ({ method: 'POST', body: JSON.stringify(body) });
const asDataUri = async blob => `data:${blob.type.split(';')[0]};base64,` + Buffer.from(await blob.arrayBuffer()).toString('base64');
const report = new Report(), step = report.step.bind(report);

const signIn = who => step('登入（' + (who === 'seller' ? '賣家' : '買家') + '）', async () => {
  const answer = await api.createApi(address, () => null)('/auth/login', post({ phoneNumber: accounts[who], password: accounts.password }));
  session.encodeSession(address, answer.token);
  const call = api.createApi(address, () => answer.token);
  return { token: answer.token, call, id: session.parseSessionUser(await call('/users/me')).id };
});
const seller = await signIn('seller'), buyer = await signIn('buyer');

const send = async (member, color) => {
  const id = randomUUID(), body = new FormData();
  body.append('clientUploadId', id); body.append('capturePurpose', 'MANUAL_PHOTO'); body.append('image', jpeg(await picture(color)), 'photo.jpg');
  return [id, await upload.uploadPhotoRecord(member.call, address, id, body)];
};
const [uploadId, record] = await step('上傳商品照片', async () => send(need(seller), '#4080c0')) ?? [];
await step('查回剛上傳的照片', async () => {
  const found = form.parsePhotoRecord(await need(seller).call('/listing-media/by-upload-id/' + need(uploadId)), address);
  need(found.id === record.id, '查回的不是同一張照片');
});
await step('看自己的照片縮圖', () => thumb.privateListingThumbnailDataUri(need(record).thumbnailUrl, address, seller.token, AbortSignal.timeout(15000), false, { toDataUri: asDataUri }));
const listing = await step('刊登商品', async () => {
  const value = { ...form.emptyListingForm, title: '合成藍色檯燈', description: '隔離測試，不是真實商品。', price: '320', county: '臺北市', district: '中正區', latitude: '25.03', longitude: '121.52', consent: true };
  const answer = await need(seller).call('/listings', post(form.buildListingBody(value, randomUUID(), [need(record).id], true)));
  need(answer.status === 'ACTIVE', '刊登後的狀態是 ' + answer.status); return answer;
});
await step('我的刊登', async () => {
  const page = managed.parseManagedListingPage(await need(seller).call('/listings/mine?limit=50'), seller.id, address);
  need(page.items.some(item => item.id === need(listing).id), '我的刊登裡沒有剛刊登的商品');
});
await step('商品頁（會員刊登）', async () => search.parsePublicListing(await need(buyer).call('/listings/' + need(listing).id), address, false, true));
await step('賣家頁', async () => {
  const page = front.parseStorefront(await need(buyer).call('/users/' + need(seller).id + '/storefront'), seller.id, address);
  need(page.items.length, '賣家頁沒有商品');
});

await step('探索清單有會員刊登與外部商品', async () => {
  // The public list is prepared in the background after a change.
  for (let turn = 0; ; turn++) {
    try {
      const page = discovery.parseNativeDiscovery(await need(buyer).call('/discovery?source=all&sort=newest&limit=24'), address, false, false);
      const kinds = page.items.map(item => item.kind);
      if (kinds.includes('listing') && kinds.filter(kind => kind === 'source').length >= 3) return;
      need(turn < 45, '只有：' + kinds.join('、'));
    } catch (error) { if (error.status !== 503 || turn >= 45) throw error; }
    await new Promise(done => setTimeout(done, 1000));
  }
});
await step('探索地圖', async () => discovery.parseNativeDiscovery(await need(buyer).call('/discovery?source=all&sort=newest&limit=24&presentation=map&bbox=119,21.5,122.5,25.5'), address, false, true));
await step('縣市填成里的舊刊登顯示成正確的縣市，也篩得到', async () => {
  const [, own] = await send(need(seller), '#c0a040');
  const value = { ...form.emptyListingForm, title: '合成黃色檯燈', description: '隔離測試，不是真實商品。', price: '330', county: '柏翠里', district: '板橋區', latitude: '25.01', longitude: '121.47', consent: true };
  const { id } = await seller.call('/listings', post(form.buildListingBody(value, randomUUID(), [own.id], true)));
  const right = (area, where) => need(area?.county === '新北市' && area.district === '板橋區柏翠里', `${where}顯示成「${area?.county} ${area?.district}」`);
  right(search.parsePublicListing(await need(buyer).call('/listings/' + id), address, false, true).location, '商品頁');
  right(managed.parseManagedListingPage(await seller.call('/listings/mine?limit=50'), seller.id, address).items.find(item => item.id === id)?.location, '我的刊登');
  right(front.parseStorefront(await buyer.call('/users/' + seller.id + '/storefront'), seller.id, address).items.find(item => item.id === id)?.location, '賣家頁');
  for (let turn = 0; ; turn++) {
    const inCounty = async county => { try { return discovery.parseNativeDiscovery(await buyer.call('/discovery?source=listing&sort=newest&limit=24&county=' + encodeURIComponent(county)), address, false, false).items.find(item => item.id === id); } catch (error) { if (error.status !== 503) throw error; } };
    const found = await inCounty('新北市');
    if (found) { right(found, '探索'); need(!await inCounty('柏翠里'), '用「柏翠里」還篩得到'); return; }
    need(turn < 45, '選新北市找不到這件'); await new Promise(done => setTimeout(done, 1000));
  }
});
const outside = await step('外部商品清單', async () => { const page = leads.parseLeadPage(await need(buyer).call('/source-leads?presentation=1&approximate=1&q=')); need(page.items.length >= 1, '清單是空的'); return page; });
const every = await step('外部商品（探索列出的每一件都打得開）', async () => {
  const page = discovery.parseNativeDiscovery(await need(buyer).call('/discovery?source=source&sort=newest&limit=24'), address, false, false);
  need(page.items.length >= 3, '外部商品只有 ' + page.items.length + ' 件');
  for (const item of page.items) leads.parseLead(await buyer.call('/source-leads/' + item.id + '?presentation=1&photos=2&approximate=1&unlocated=1'));
  return page.items.length;
});

const room = await step('買家開聊天', async () => chat.parseChatRoom(await need(buyer).call('/chat/conversations', post({ listingId: need(listing).id })), buyer.id));
const messages = member => member.call('/chat/conversations/' + room.id + '/messages?limit=50').then(value => chat.parseMessagePage(value, room));
await step('傳文字訊息', async () => chat.parseChatMessage(await need(buyer).call('/chat/conversations/' + need(room).id + '/messages', post(chat.messageBody(randomUUID(), '請問還在嗎'))), room));
const sent = await step('傳聊天照片', async () => {
  const bytes = await picture('#c04040'), request = photo.photoMessageRequest({ clientMessageId: randomUUID(), text: '商品照片', photoHash: await sha256(bytes) }), body = new FormData();
  body.append('clientMessageId', request.clientMessageId); body.append('text', request.text); body.append('photo', jpeg(bytes), 'chat-photo.jpg');
  return photo.photoMessageReceipt(await need(buyer).call(`/chat/conversations/${need(room).id}/photo-messages`, { method: 'POST', body, timeoutMs: 60000 }), room, buyer.id, request);
});
await step('賣家收到訊息和照片', async () => {
  const inbox = chat.parseChatInbox(await need(seller).call('/chat/conversations?limit=25'), seller.id);
  need(inbox.items.some(item => item.id === need(room).id), '賣家的聊天清單沒有這個聊天');
  need((await messages(seller)).items.some(message => message.id === need(sent).id), '賣家沒收到照片訊息');
});
await step('賣家打開聊天照片', async () => {
  // The App's own function reads the picture with a browser reader that Node does not have.
  globalThis.FileReader ??= class { readAsDataURL(blob) { void asDataUri(blob).then(value => { this.result = value; this.onloadend(); }); } };
  await thumb.privateChatPhotoDataUri(need(room).id, need(sent).id, address, need(seller).token, AbortSignal.timeout(15000));
});

const root = '/native-wishes';
const list = await step('建立願望清單', async () => wish.parseManagedList((await need(buyer).call(root + '/lists', post({ clientRequestId: randomUUID(), title: '合成願望', description: null, isPublic: false }))).resource));
const wished = await step('新增有照片的願望', async () => {
  const [, own] = await send(need(buyer), '#40a060');
  const body = { clientRequestId: randomUUID(), ...wish.wishDraftBody({ name: '合成藍色檯燈', notes: '', link: '', imageUrl: '', budget: '500', currency: 'TWD' }, own.id) };
  return wish.parseManagedWish((await buyer.call(`${root}/lists/${need(list).id}/items`, post(body))).resource);
});
await step('打開願望清單', async () => {
  wish.parseManagementPage(await need(buyer).call(root + '/lists'), wish.parseManagedList, 25);
  const page = await buyer.call(`${root}/lists/${need(list).id}`);
  need(page.items.map(wish.parseManagedWish).some(item => item.id === need(wished).id), '清單裡沒有剛新增的願望');
});
await step('願望配到的商品', async () => wishes.parseWishMatchPage(await need(buyer).call(wishes.wishMatchPath(need(wished).id, search.emptySearchFilters, search.TAIWAN_BOUNDS, '', true)), wished.id, address));
await step('首頁的願望配對', async () => home.parseHomeWishMatches(await need(buyer).call('/discovery/wish-matches'), address));
report.finish();
