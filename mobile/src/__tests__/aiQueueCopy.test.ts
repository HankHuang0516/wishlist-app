import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { aiNoticeText, aiQueueText, etaText, marketingFailureText, parseAiQueue, parseAiStatus, taipeiTime, type AiQueue } from '../aiQueueCopy';
import { parseListingAiState } from '../listingAiDraft';

// 2026-12-04 (owner): the AI queue only said "AI 排隊中"; a marketing job whose image generator ran out of MiniMax
// credits ended with no images and no reason; 「重試 AI」 stayed on finished photos and did nothing when pressed.
const now = Date.parse('2026-12-04T11:40:00Z'); // 19:40 in Taipei
const q = (value: Partial<AiQueue>): AiQueue => ({ state: 'WAITING', ahead: 0, etaSeconds: 35, since: null, until: null, ...value });

describe('AI queue wording', () => {
  it('names the place in line and a rough wait', () => {
    expect(aiQueueText('photo', 'PENDING', q({ ahead: 2, etaSeconds: 105 }), now)).toBe('AI 排隊中，前面還有 2 張照片，預計約 2 分鐘完成');
    expect(aiQueueText('photo', 'PENDING', q({}), now)).toBe('AI 排隊中，你的照片排第一個，預計不到 1 分鐘完成');
    expect(aiQueueText('photo', 'PROCESSING', q({ state: 'WORKING', etaSeconds: 20 }), now)).toBe('AI 辨識中，預計不到 1 分鐘完成');
    expect(aiQueueText('photo', 'PROCESSING', q({ state: 'WORKING', etaSeconds: null }), now)).toBe('AI 辨識中');
    expect(aiQueueText('marketing', 'PENDING', q({ ahead: 1, etaSeconds: 300 }), now)).toBe('已排隊，前面還有 1 件，預計約 5 分鐘完成');
    expect(aiQueueText('marketing', 'PROCESSING', q({ state: 'WORKING', etaSeconds: 90 }), now)).toBe('正在生成四張圖片與文案，預計約 2 分鐘完成');
  });
  it('a pause or outage says since when, that the end is unknown, and that it continues by itself', () => {
    const paused = aiQueueText('marketing', 'PENDING', q({ state: 'PAUSED', etaSeconds: null, since: '2026-12-04T11:28:43Z' }), now);
    expect(paused).toBe('19:28 起行銷小助手滿載（AI 生圖額度用完），恢復時間還不確定。恢復後會自動接著生成，不用重新按。超過一天沒有恢復，這次會停止，不扣次數。');
    expect(aiQueueText('photo', 'PENDING', q({ state: 'PAUSED', etaSeconds: null, since: '2026-12-04T11:28:43Z' }), now))
      .toBe('19:28 起 AI 辨識滿載（AI 額度用完），恢復時間還不確定。恢復後會自動接著辨識，不用重新按。');
    // A known recovery time is shown; it is never made up.
    expect(aiQueueText('marketing', 'PENDING', q({ state: 'PAUSED', etaSeconds: null, since: '2026-12-04T11:28:43Z', until: '2026-12-04T16:30:00Z' }), now))
      .toMatch(/^19:28 起行銷小助手滿載（AI 生圖額度用完），預計 12\/5 00:30 恢復。/);
    const offline = aiQueueText('photo', 'PENDING', q({ state: 'OFFLINE', etaSeconds: null, since: '2026-12-03T15:05:00Z' }), now);
    expect(offline).toBe('12/3 23:05 起連不上 AI 辨識服務，恢復時間還不確定。恢復後會自動接著辨識，不用重新按。');
  });
  it("a marketing job's one-day limit follows the job, not the state shown", () => {
    const since = '2026-12-04T11:28:43Z', day = '超過一天沒有恢復，這次會停止，不扣次數。';
    // Deferred, then the Mac stopped answering: the day still runs, so it is still said.
    expect(aiQueueText('marketing', 'PENDING', q({ state: 'OFFLINE', etaSeconds: null, since, stopsAfterDay: true }), now))
      .toBe(`19:28 起行銷小助手連不上 AI 服務，恢復時間還不確定。恢復後會自動接著生成，不用重新按。${day}`);
    // Waiting behind the pause but never deferred: nothing ends it, so no limit is promised.
    expect(aiQueueText('marketing', 'PENDING', q({ state: 'PAUSED', etaSeconds: null, since, stopsAfterDay: false }), now)).not.toContain('一天');
    // An older server leaves the field out and only reported PAUSED for deferred jobs.
    expect(aiQueueText('marketing', 'PENDING', q({ state: 'PAUSED', etaSeconds: null, since }), now)).toContain(day);
    expect(aiQueueText('marketing', 'PENDING', q({ state: 'OFFLINE', etaSeconds: null, since }), now)).not.toContain('一天');
    expect(parseAiQueue({ state: 'OFFLINE', ahead: 0, etaSeconds: null, since, until: null, stopsAfterDay: true })?.stopsAfterDay).toBe(true);
    expect(parseAiQueue({ state: 'OFFLINE', ahead: 0, etaSeconds: null, since, until: null, stopsAfterDay: 'yes' })).not.toHaveProperty('stopsAfterDay');
  });
  it('an older server without a queue keeps the plain status', () => {
    expect(aiQueueText('photo', 'PENDING', null, now)).toBe('AI 排隊中');
    expect(aiQueueText('marketing', 'PENDING', null, now)).toBe('已排隊，完成後畫面會自動更新');
  });
  it('English for the web page', () => {
    expect(aiQueueText('marketing', 'PENDING', q({ ahead: 3, etaSeconds: 600 }), now, 'en')).toBe('Queued, 3 ahead, done in about 10 minutes');
    expect(aiQueueText('marketing', 'PENDING', q({ state: 'PAUSED', etaSeconds: null, since: '2026-12-04T11:28:43Z' }), now, 'en'))
      .toBe('The marketing assistant is overloaded (the AI image allowance is used up) since 19:28 (Taipei); no recovery time yet. It continues by itself when the service is back, no need to press again. If it is not back within a day, this request stops and no use is counted.');
    expect(marketingFailureText('GENERATOR_UNAVAILABLE', 'en')).toMatch(/no use was counted/);
  });
  it('a failed marketing job says why and that no use was counted', () => {
    expect(marketingFailureText('GENERATOR_UNAVAILABLE')).toBe('AI 生圖服務一天內沒有恢復，這次沒有完成行銷圖與文案，沒有扣次數。按下方按鈕可以重新排隊。');
    expect(marketingFailureText('GENERATION_FAILED')).toBe('這次沒有完成行銷圖與文案，沒有扣次數。按下方按鈕可以重新排隊。');
    expect(marketingFailureText(null)).toBe('這次沒有完成行銷圖與文案，沒有扣次數。按下方按鈕可以重新排隊。');
    // While new generation is paused the button cannot be used, so the text does not point at it.
    expect(marketingFailureText('GENERATION_FAILED', 'zh', false)).toBe('這次沒有完成行銷圖與文案，沒有扣次數。');
  });
  it('never tells the seller to retry or try later', () => {
    const states: AiQueue[] = [q({}), q({ ahead: 4 }), q({ state: 'WORKING' }), q({ state: 'PAUSED', etaSeconds: null, since: '2026-12-04T11:00:00Z' }),
      q({ state: 'OFFLINE', etaSeconds: null, since: '2026-12-04T11:00:00Z' })];
    const texts = [...states.flatMap(state => (['photo', 'marketing'] as const).flatMap(kind =>
      (['PENDING', 'PROCESSING'] as const).map(status => aiQueueText(kind, status, state, now)))),
      ...['GENERATION_FAILED', 'GENERATOR_UNAVAILABLE', 'WORKER_TIMEOUT', null].map(code => marketingFailureText(code))];
    for (const text of texts) expect(text).not.toMatch(/重試|稍後再試|再試一次/);
  });
  it('times are Taipei time; under a minute is not rounded up to a minute', () => {
    expect(taipeiTime('2026-12-04T16:30:00Z', now)).toBe('12/5 00:30');
    expect(etaText(59)).toBe('預計不到 1 分鐘完成');
    expect(etaText(61)).toBe('預計約 2 分鐘完成');
  });
  it('a malformed queue is ignored instead of breaking the status read', () => {
    expect(parseAiQueue({ state: 'WAITING', ahead: -1, etaSeconds: 3, since: null })).toBeNull();
    expect(parseAiQueue({ state: 'SOMETHING', ahead: 0, etaSeconds: 3, since: null })).toBeNull();
    expect(parseAiQueue({ state: 'PAUSED', ahead: 0, etaSeconds: null, since: 'yesterday' })).toBeNull();
    expect(parseAiQueue('x')).toBeNull();
    expect(parseAiQueue({ state: 'PAUSED', ahead: 0, etaSeconds: null, since: '2026-12-04T11:00:00.000Z' })).toMatchObject({ state: 'PAUSED' });
  });
  it('photo AI states carry the queue only while waiting', () => {
    const id = '41fe5714-b31f-475d-b040-01e2a5c2e1cb';
    expect(parseListingAiState({ mediaId: id, status: 'PENDING', draft: null, queue: { state: 'WAITING', ahead: 2, etaSeconds: 105, since: null } }, id).queue)
      .toEqual({ state: 'WAITING', ahead: 2, etaSeconds: 105, since: null, until: null });
    expect(parseListingAiState({ mediaId: id, status: 'PENDING', draft: null, queue: { state: 'WAITING' } }, id).queue).toBeNull();
    expect(parseListingAiState({ mediaId: id, status: 'FAILED', draft: null, queue: { state: 'WAITING', ahead: 0, etaSeconds: 1, since: null } }, id).queue).toBeNull();
    // After three recognitions the button goes away, from a status read or from a restored draft.
    expect(parseListingAiState({ mediaId: id, status: 'FAILED', draft: null, retryLimitReached: true }, id).retryLimitReached).toBe(true);
    expect(parseListingAiState({ mediaId: id, status: 'FAILED', draft: null, aiDraftAttempts: 3 }, id).retryLimitReached).toBe(true);
    expect(parseListingAiState({ mediaId: id, status: 'FAILED', draft: null, aiDraftAttempts: 1 }, id).retryLimitReached).toBe(false);
  });
});

describe('overload notices before anything is sent', () => {
  const paused = { state: 'PAUSED' as const, since: '2026-12-04T11:51:03Z', until: null };
  it('says what is overloaded, since when, that recovery time is unknown, and what happens to what is sent now', () => {
    expect(aiNoticeText('marketing', paused, now)).toBe('19:51 起行銷小助手滿載（AI 生圖額度用完），恢復時間還不確定。現在送出會先排隊並先算入本月次數，恢復後會自動生成；一天內沒有恢復就停止，這次不算。');
    expect(aiNoticeText('listingPhoto', paused, now)).toBe('19:51 起 AI 辨識滿載（AI 額度用完），恢復時間還不確定。照片可以先拍先存，恢復後會自動接著辨識，不會多算辨識次數。');
    expect(aiNoticeText('wishPhoto', paused, now)).toBe('19:51 起 AI 辨識滿載（AI 額度用完），恢復時間還不確定。願望會先存好，恢復後會自動接著辨識，不會重複扣辨識次數。');
    expect(aiNoticeText('listingPhoto', { state: 'OFFLINE', since: '2026-12-04T11:51:03Z', until: null }, now))
      .toBe('19:51 起連不上 AI 辨識服務，恢復時間還不確定。照片可以先拍先存，恢復後會自動接著辨識，不會多算辨識次數。');
    // The one-day limit belongs to a real pause only; an unreachable service has none (Codex review).
    expect(aiNoticeText('marketing', { state: 'OFFLINE', since: '2026-12-04T11:51:03Z', until: null }, now))
      .toBe('19:51 起行銷小助手連不上 AI 服務，恢復時間還不確定。現在送出會先排隊並先算入本月次數，恢復後會自動生成。');
    // A rate limit is 「忙線」, not 「額度用完」.
    expect(aiNoticeText('listingPhoto', { ...paused, cause: 'RATE_LIMIT' }, now)).toMatch(/^19:51 起 AI 辨識滿載（AI 服務忙線），/);
    // The free adjustment: sending it uses it.
    expect(aiNoticeText('marketing', paused, now, 'zh', true)).toBe('19:51 起行銷小助手滿載（AI 生圖額度用完），恢復時間還不確定。現在送出會先排隊，恢復後會自動重新生成；送出就會用掉這次免費調整，一天內沒有恢復就停止。');
    expect(aiNoticeText('marketing', { ...paused, until: '2026-12-04T15:00:00Z' }, now)).toMatch(/預計 23:00 恢復。/);
    expect(aiNoticeText('marketing', paused, now, 'en')).toMatch(/^The marketing assistant is overloaded \(the AI image allowance is used up\) since 19:51 \(Taipei\); no recovery time yet\./);
    for (const feature of ['marketing', 'listingPhoto', 'wishPhoto'] as const) for (const state of ['PAUSED', 'OFFLINE'] as const)
      expect(aiNoticeText(feature, { ...paused, state }, now)).not.toMatch(/重試|稍後再試|再試一次/);
  });
  it('a missing or malformed status shows no notice', () => {
    expect(parseAiStatus(undefined)).toEqual({ wishPhoto: null, listingPhoto: null, marketing: null });
    expect(parseAiStatus({ marketing: { state: 'BUSY' }, listingPhoto: { state: 'PAUSED', since: 'x', until: null } }))
      .toEqual({ wishPhoto: null, listingPhoto: { state: 'PAUSED', since: null, until: null, cause: 'ALLOWANCE' }, marketing: null });
  });
});

describe('photo cards and the marketing assistant', () => {
  const read = (file: string) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
  it('every App entry that uses the AI worker shows the overload notice before anything is sent', () => {
    const composer = read('ListingBatchComposer.tsx'), marketing = read('MarketingAssistant.tsx'), wish = read('WishScreen.tsx');
    expect(composer).toMatch(/const aiStatus = useAiStatus\(api\)/);
    expect(composer).toMatch(/aiNoticeText\('listingPhoto', aiStatus\.listingPhoto\)/);
    expect(composer).toMatch(/aiNotice=\{aiStatus\.marketing\}/);
    expect(marketing).toMatch(/aiNoticeText\('marketing', overload\)/);
    expect(marketing).toMatch(/aiNoticeText\('marketing', overload, now, 'zh', true\)/);
    expect(wish).toMatch(/editorFooter[\s\S]{0,400}aiNoticeText\('wishPhoto', aiStatus\.wishPhoto\)/);
    expect(marketing).toMatch(/目前滿載（AI 生圖額度用完）/);
    expect(wish).toMatch(/aiNoticeText\('wishPhoto', aiStatus\.wishPhoto\)/);
  });
  const composer = read('ListingBatchComposer.tsx'), marketing = read('MarketingAssistant.tsx');
  it('the recognize button appears only where pressing it does something, and is named by what it does', () => {
    const button = composer.slice(composer.indexOf('{!card.published && (!card.record ||'), composer.indexOf("'開始 AI 辨識'") + 20);
    expect(button).toMatch(/card\.ai === 'FAILED' \|\| card\.ai === 'SKIPPED'/);
    expect(button).toMatch(/!card\.aiRetryLimit/);
    expect(button).toContain("'重新上傳照片'"); expect(button).toContain("'重新辨識'");
    expect(button).not.toMatch(/重試/);
    expect(composer).toMatch(/LISTING_AI_RETRY_LIMIT/);
    // A lost reply is checked with a read before anything is said; no "這次沒有送出".
    expect(composer).toMatch(/confirmAiState\(card\.key, card\.record\.id, card\.ai\)/);
    expect(composer).toMatch(/confirmAiState\(card\.key, savedId, 'SKIPPED'\)/);
    // Re-sent only after reads show nothing changed; a refusal because AI is not open is handled before that.
    expect(composer).toMatch(/state\.status !== before/);
    expect(composer.slice(composer.indexOf('async function retry'), composer.indexOf('async function confirmAiState'))).toMatch(/LISTING_AI_UNAVAILABLE/);
    expect(composer).not.toMatch(/這次沒有送出辨識|這次沒有排進/);
    expect(composer).toMatch(/aiDraftAttempts: row\.aiDraftAttempts/);
  });
  it('waiting cards and marketing jobs show the queue; a failed job shows its reason', () => {
    expect(composer).toMatch(/aiQueueText\('photo', card\.ai, card\.queue\)/);
    expect(marketing).toMatch(/aiQueueText\('marketing', job\.status, parseAiQueue\(job\.queue\)\)/);
    expect(marketing).toMatch(/marketingFailureText\(job\.failureCode\)/);
    // A paused or unreachable generator is not working on the job, so the spinner is not shown then.
    expect(marketing).toMatch(/\['PAUSED', 'OFFLINE'\]\.includes\(parseAiQueue\(job\.queue\)\?\.state \?\? ''\) && <ActivityIndicator \/>/);
    expect(marketing).not.toMatch(/重試|稍後再試/);
  });
});
