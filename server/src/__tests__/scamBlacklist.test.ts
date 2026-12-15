// 疑似詐騙黑名單改讀 EClaw 公開案件列表：全部用假帳號/假案件 mock fetch，不連正式站。
import { refreshScamBlacklist, resetScamBlacklistCacheForTest, scamCaseUrlFor, scamCaseUrlForAsync, sourceAccount } from '../lib/scamBlacklist';

const CASE_1 = '11111111-2222-4333-8444-555555555555';
const CASE_2 = '66666666-7777-4888-8999-000000000000';
const originalFetch = global.fetch;
const originalApiUrl = process.env.SCAM_RECORDS_API_URL;

const json = (body: unknown) => ({ ok: true, status: 200, json: async () => body });

function mockCases() {
  const fetchMock = jest.fn(async (url: string) => {
    if (url.endsWith('/scam-records/api/cases')) return json({ cases: [
      { id: CASE_1, platform: 'Threads', accountName: '@qa-fake-a', accountUrl: 'https://www.threads.com/@qa-fake-a' },
      { id: CASE_2, platform: 'Threads', accountName: 'qa-fake-c', accountUrl: 'https://www.threads.com/@qa-fake-c' },
    ] });
    if (url.endsWith('/scam-records/api/cases/' + CASE_1)) return json({ case: {
      id: CASE_1, platform: 'Threads', accountName: '@qa-fake-a',
      posts: [
        { accountName: '@qa-fake-a', url: 'https://www.threads.com/@qa-fake-a/post/AAA' },
        { accountName: '@qa-fake-b', url: 'https://www.threads.com/@qa-fake-b/post/BBB' },
      ],
    } });
    if (url.endsWith('/scam-records/api/cases/' + CASE_2)) return json({ case: {
      id: CASE_2, platform: 'Threads', accountName: 'qa-fake-c', posts: [],
    } });
    return { ok: false, status: 404, json: async () => ({}) };
  });
  global.fetch = fetchMock as unknown as typeof fetch;
  return fetchMock;
}

beforeEach(() => {
  resetScamBlacklistCacheForTest();
  process.env.SCAM_RECORDS_API_URL = 'https://scam-records.example.invalid';
});
afterEach(() => {
  global.fetch = originalFetch;
  if (originalApiUrl === undefined) delete process.env.SCAM_RECORDS_API_URL;
  else process.env.SCAM_RECORDS_API_URL = originalApiUrl;
});

test('公開案件的主帳號與 posts 其他帳號都對應到案件', async () => {
  mockCases();
  await refreshScamBlacklist();
  expect(scamCaseUrlFor('https://www.threads.com/@qa-fake-a/post/ABC')).toBe('https://eclawbot.com/scam-records/#case/' + CASE_1);
  // 同案第二帳號只出現在詳情 posts，列表沒有——必須抓詳情才標得到。
  expect(scamCaseUrlFor('https://www.threads.net/@QA-FAKE-B/post/XYZ')).toBe('https://eclawbot.com/scam-records/#case/' + CASE_1);
  expect(await scamCaseUrlForAsync('https://www.threads.com/@qa-fake-c/post/ABC')).toBe('https://eclawbot.com/scam-records/#case/' + CASE_2);
  expect(scamCaseUrlFor('https://www.threads.com/@someoneelse/post/ABC')).toBeNull();
  expect(scamCaseUrlFor('https://www.ruten.com.tw/item/22650372919679/')).toBeNull();
  expect(sourceAccount('not a url')).toBeNull();
});

test('TTL 內不重抓；案件下架後刷新即消失', async () => {
  const fetchMock = mockCases();
  await refreshScamBlacklist();
  const calls = fetchMock.mock.calls.length;
  await refreshScamBlacklist();
  expect(fetchMock.mock.calls.length).toBe(calls);
  // 模擬下架：清快取後列表回空，紅字跟著消失。
  resetScamBlacklistCacheForTest();
  global.fetch = jest.fn(async () => json({ cases: [] })) as unknown as typeof fetch;
  await refreshScamBlacklist();
  expect(scamCaseUrlFor('https://www.threads.com/@qa-fake-a/post/ABC')).toBeNull();
});

test('抓取失敗用空清單不擋，之後成功仍可載入', async () => {
  global.fetch = jest.fn(async () => { throw new Error('offline'); }) as unknown as typeof fetch;
  expect(await scamCaseUrlForAsync('https://www.threads.com/@qa-fake-a/post/ABC')).toBeNull();
  // 失敗後 60 秒內不重試（避免每個請求都等逾時）；清快取模擬重試時間到。
  resetScamBlacklistCacheForTest();
  mockCases();
  expect(await scamCaseUrlForAsync('https://www.threads.com/@qa-fake-a/post/ABC')).toContain('#case/' + CASE_1);
});

test('詳情抓不到時至少用列表主帳號', async () => {
  global.fetch = jest.fn(async (url: string) => url.endsWith('/scam-records/api/cases')
    ? json({ cases: [{ id: CASE_1, platform: 'Threads', accountName: '@qa-fake-a', accountUrl: 'https://www.threads.com/@qa-fake-a' }] })
    : { ok: false, status: 500, json: async () => ({}) }) as unknown as typeof fetch;
  await refreshScamBlacklist();
  expect(scamCaseUrlFor('https://www.threads.com/@qa-fake-a/post/ABC')).toContain('#case/' + CASE_1);
  expect(scamCaseUrlFor('https://www.threads.com/@qa-fake-b/post/ABC')).toBeNull();
});
