// What a seller reads while an AI job waits, the same in the app and on the web page. The server sends `queue`
// with a waiting photo draft or marketing job: how many jobs are ahead, a rough wait, and whether the AI service is
// paused (the AI allowance is used up: 「滿載」) or unreachable. Without it (an older server) the plain status stays.
// `until` is the known recovery time; null when nobody knows, and the page says so instead of guessing.
export type AiQueueState = 'WAITING' | 'WORKING' | 'PAUSED' | 'OFFLINE';
// `cause` (PAUSED only): ALLOWANCE = the AI allowance is used up, RATE_LIMIT = the AI service is busy (rate limited).
export type AiPauseCause = 'ALLOWANCE' | 'RATE_LIMIT';
// `stopsAfterDay` (marketing): the job was deferred and ends if the service is not back within a day of that. An older
// server leaves it out; it only reported PAUSED for such jobs.
export type AiQueue = { state: AiQueueState; ahead: number; etaSeconds: number | null; since: string | null; until: string | null; cause?: AiPauseCause;
  stopsAfterDay?: boolean };
const parseCause = (value: unknown): AiPauseCause => value === 'RATE_LIMIT' ? 'RATE_LIMIT' : 'ALLOWANCE';
export type AiQueueKind = 'photo' | 'marketing';

// A malformed or missing value is ignored rather than shown, so a status read never fails because of it.
export function parseAiQueue(value: unknown): AiQueue | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  if (!['WAITING', 'WORKING', 'PAUSED', 'OFFLINE'].includes(row.state as string)) return null;
  if (!Number.isSafeInteger(row.ahead) || (row.ahead as number) < 0 || (row.ahead as number) > 100_000) return null;
  if (!(row.etaSeconds === null || Number.isSafeInteger(row.etaSeconds) && (row.etaSeconds as number) >= 0 && (row.etaSeconds as number) <= 7 * 86_400)) return null;
  if (!(row.since === null || typeof row.since === 'string' && Number.isFinite(Date.parse(row.since)))) return null;
  const until = typeof row.until === 'string' && Number.isFinite(Date.parse(row.until)) ? row.until : null;
  return { state: row.state as AiQueueState, ahead: row.ahead as number, etaSeconds: row.etaSeconds as number | null, since: row.since as string | null, until,
    ...(row.state === 'PAUSED' ? { cause: parseCause(row.cause) } : {}), ...(typeof row.stopsAfterDay === 'boolean' ? { stopsAfterDay: row.stopsAfterDay } : {}) };
}

// Before anything is sent: is the AI behind a feature paused (allowance used up) or unreachable right now?
// `GET /api/ai/status` answers per feature for the signed-in account; null = running normally (or not open to them).
export type AiNotice = { state: 'PAUSED' | 'OFFLINE'; since: string | null; until: string | null; cause?: AiPauseCause };
export type AiFeature = 'wishPhoto' | 'listingPhoto' | 'marketing';
export function parseAiNotice(value: unknown): AiNotice | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  if (row.state !== 'PAUSED' && row.state !== 'OFFLINE') return null;
  const time = (v: unknown) => typeof v === 'string' && Number.isFinite(Date.parse(v)) ? v : null;
  return { state: row.state, since: time(row.since), until: time(row.until), ...(row.state === 'PAUSED' ? { cause: parseCause(row.cause) } : {}) };
}
export function parseAiStatus(value: unknown): Record<AiFeature, AiNotice | null> {
  const row = value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
  return { wishPhoto: parseAiNotice(row.wishPhoto), listingPhoto: parseAiNotice(row.listingPhoto), marketing: parseAiNotice(row.marketing) };
}

const TAIPEI_MS = 8 * 3_600_000;
const pad = (value: number) => String(value).padStart(2, '0');
// Taipei time (no daylight saving); a start on an earlier day also names the date.
export function taipeiTime(iso: string, now = Date.now()) {
  const at = new Date(Date.parse(iso) + TAIPEI_MS), today = new Date(now + TAIPEI_MS);
  const time = `${pad(at.getUTCHours())}:${pad(at.getUTCMinutes())}`;
  const sameDay = at.getUTCFullYear() === today.getUTCFullYear() && at.getUTCMonth() === today.getUTCMonth() && at.getUTCDate() === today.getUTCDate();
  return sameDay ? time : `${at.getUTCMonth() + 1}/${at.getUTCDate()} ${time}`;
}
export type AiQueueLocale = 'zh' | 'en';
export function etaText(seconds: number, locale: AiQueueLocale = 'zh') {
  if (locale === 'en') return seconds < 60 ? 'done in under 1 minute' : `done in about ${Math.ceil(seconds / 60)} minutes`;
  return seconds < 60 ? '預計不到 1 分鐘完成' : `預計約 ${Math.ceil(seconds / 60)} 分鐘完成`;
}

const fallback: Record<AiQueueLocale, Record<AiQueueKind, Record<'PENDING' | 'PROCESSING', string>>> = {
  zh: { photo: { PENDING: 'AI 排隊中', PROCESSING: 'AI 辨識中' },
    marketing: { PENDING: '已排隊，完成後畫面會自動更新', PROCESSING: '正在生成四張圖片與文案' } },
  en: { photo: { PENDING: 'Queued for AI', PROCESSING: 'AI is reading the photo' },
    marketing: { PENDING: 'Queued; this updates by itself when done', PROCESSING: 'Creating four images and copy' } },
};

const FEATURE_NAME: Record<AiQueueLocale, Record<AiFeature, string>> = {
  zh: { wishPhoto: 'AI 辨識', listingPhoto: 'AI 辨識', marketing: '行銷小助手' },
  en: { wishPhoto: 'AI photo reading', listingPhoto: 'AI photo reading', marketing: 'The marketing assistant' },
};
// 「21:51 起行銷小助手滿載（AI 生圖額度用完），恢復時間還不確定。」 — what stopped, since when, and the recovery time
// only when it is known. Ends with a full stop and a space-free join for Chinese.
function interruption(feature: AiFeature, notice: { state: string; since: string | null; until: string | null; cause?: AiPauseCause }, now: number, locale: AiQueueLocale) {
  const busy = notice.cause === 'RATE_LIMIT';
  const time = notice.since ? taipeiTime(notice.since, now) : '', until = notice.until ? taipeiTime(notice.until, now) : '';
  if (locale === 'en') {
    const what = notice.state === 'PAUSED'
      ? `${FEATURE_NAME.en[feature]} is overloaded (${busy ? 'the AI service is busy' : `the AI ${feature === 'marketing' ? 'image ' : ''}allowance is used up`})`
      : feature === 'marketing' ? 'The marketing assistant cannot reach the AI service' : 'The AI photo service cannot be reached';
    return `${what}${time ? ` since ${time} (Taipei)` : ''}; ${until ? `expected back at ${until} (Taipei)` : 'no recovery time yet'}.`;
  }
  const what = notice.state === 'PAUSED'
    ? `${FEATURE_NAME.zh[feature]}滿載（${busy ? 'AI 服務忙線' : `AI ${feature === 'marketing' ? '生圖' : ''}額度用完`}）`
    : feature === 'marketing' ? '行銷小助手連不上 AI 服務' : '連不上 AI 辨識服務';
  // Chinese text keeps a space before a Latin word: 「19:28 起 AI 辨識滿載」, 「19:28 起行銷小助手滿載」.
  const start = time ? `${time} 起${/^[A-Za-z]/.test(what) ? ' ' : ''}` : '';
  return `${start}${what}，${until ? `預計 ${until} 恢復` : '恢復時間還不確定'}。`;
}

// The notice next to the button, before anything is sent: what happens to what they send now, and when a use is
// counted (Hank's rule: say it as it is). `revision` is the marketing assistant's one free adjustment.
export function aiNoticeText(feature: AiFeature, notice: AiNotice, now = Date.now(), locale: AiQueueLocale = 'zh', revision = false) {
  const head = interruption(feature, notice, now, locale), paused = notice.state === 'PAUSED';
  if (locale === 'en') {
    if (feature === 'marketing') return head + (revision
      ? ` An adjustment sent now waits in the queue and is made by itself when the service is back; sending it uses your free adjustment${paused ? ', and it stops if the service is not back within a day' : ''}.`
      : ` A request sent now waits in the queue and counts as this month's use; it is created by itself when the service is back${paused ? ', and if it is not back within a day it stops and is not counted' : ''}.`);
    return head + (feature === 'listingPhoto'
      ? ' You can still take and save photos; AI reading continues by itself when the service is back, without using another try.'
      : ' Your wish is saved; AI reading continues by itself when the service is back, without counting again.');
  }
  if (feature === 'marketing') return head + (revision
    ? `現在送出會先排隊，恢復後會自動重新生成；送出就會用掉這次免費調整${paused ? '，一天內沒有恢復就停止' : ''}。`
    : `現在送出會先排隊並先算入本月次數，恢復後會自動生成${paused ? '；一天內沒有恢復就停止，這次不算' : ''}。`);
  return head + (feature === 'listingPhoto'
    ? '照片可以先拍先存，恢復後會自動接著辨識，不會多算辨識次數。'
    : '願望會先存好，恢復後會自動接著辨識，不會重複扣辨識次數。');
}

export function aiQueueText(kind: AiQueueKind, status: 'PENDING' | 'PROCESSING', queue: AiQueue | null, now = Date.now(),
  locale: AiQueueLocale = 'zh') {
  if (!queue) return fallback[locale][kind][status];
  const en = locale === 'en';
  if (queue.state === 'PAUSED' || queue.state === 'OFFLINE') {
    const stops = kind === 'marketing' && (queue.stopsAfterDay ?? queue.state === 'PAUSED');
    const tail = locale === 'en'
      ? ` It continues by itself when the service is back, no need to press again.${stops ? ' If it is not back within a day, this request stops and no use is counted.' : ''}`
      : `恢復後會自動接著${kind === 'photo' ? '辨識' : '生成'}，不用重新按。${stops ? '超過一天沒有恢復，這次會停止，不扣次數。' : ''}`;
    return interruption(kind === 'photo' ? 'listingPhoto' : 'marketing', queue, now, locale) + tail;
  }
  const eta = queue.etaSeconds === null ? '' : `${en ? ', ' : '，'}${etaText(queue.etaSeconds, locale)}`;
  if (queue.state === 'WORKING')
    return `${en ? kind === 'photo' ? 'AI is reading the photo' : 'Creating four images and copy'
      : kind === 'photo' ? 'AI 辨識中' : '正在生成四張圖片與文案'}${eta}`;
  // The photo worker also serves other kinds of work in turn, so a photo's place is only promised among photos.
  if (en) return kind === 'photo' ? `Queued for AI, ${queue.ahead === 0 ? 'your photo is first' : `${queue.ahead} photos ahead`}${eta}`
    : `Queued, ${queue.ahead === 0 ? 'you are next' : `${queue.ahead} ahead`}${eta}`;
  return kind === 'photo' ? `AI 排隊中，${queue.ahead === 0 ? '你的照片排第一個' : `前面還有 ${queue.ahead} 張照片`}${eta}`
    : `已排隊，${queue.ahead === 0 ? '下一個就輪到你' : `前面還有 ${queue.ahead} 件`}${eta}`;
}

// A photo whose recognition failed: what the seller can do next.
export function photoAiFailedText(retryLimitReached: boolean) {
  return retryLimitReached ? 'AI 辨識 3 次都沒有成功，請自己填寫商品資料' : 'AI 沒有完成，可以重新辨識或自己填寫';
}

// Why a marketing job ended without images and copy. A FAILED job is not counted against the month's free uses, and a
// paid use reserved for it is returned. The pointer to the button is only given while the button can be used.
export function marketingFailureText(failureCode: string | null, locale: AiQueueLocale = 'zh', canQueueAgain = true) {
  if (locale === 'en') {
    const why = failureCode === 'GENERATOR_UNAVAILABLE' ? 'AI image generation did not come back within a day'
      : failureCode === 'WORKER_TIMEOUT' ? 'AI image generation took too long' : 'The marketing images and copy were not finished';
    return `${why}, so nothing was delivered this time and no use was counted.${canQueueAgain ? ' Use the button below to queue again.' : ''}`;
  }
  const why = failureCode === 'GENERATOR_UNAVAILABLE' ? 'AI 生圖服務一天內沒有恢復，這次沒有完成行銷圖與文案'
    : failureCode === 'WORKER_TIMEOUT' ? 'AI 生圖花太久沒有完成，這次沒有完成行銷圖與文案'
    : '這次沒有完成行銷圖與文案';
  return `${why}，沒有扣次數。${canQueueAgain ? '按下方按鈕可以重新排隊。' : ''}`;
}
