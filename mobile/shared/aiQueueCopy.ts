// What a seller reads while an AI job waits, the same in the app and on the web page. The server sends `queue`
// with a waiting photo draft or marketing job: how many jobs are ahead, a rough wait, and whether the AI service is
// paused (the image generator has no capacity) or unreachable. Without it (an older server) the plain status stays.
export type AiQueueState = 'WAITING' | 'WORKING' | 'PAUSED' | 'OFFLINE';
export type AiQueue = { state: AiQueueState; ahead: number; etaSeconds: number | null; since: string | null };
export type AiQueueKind = 'photo' | 'marketing';

// A malformed or missing value is ignored rather than shown, so a status read never fails because of it.
export function parseAiQueue(value: unknown): AiQueue | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  if (!['WAITING', 'WORKING', 'PAUSED', 'OFFLINE'].includes(row.state as string)) return null;
  if (!Number.isSafeInteger(row.ahead) || (row.ahead as number) < 0 || (row.ahead as number) > 100_000) return null;
  if (!(row.etaSeconds === null || Number.isSafeInteger(row.etaSeconds) && (row.etaSeconds as number) >= 0 && (row.etaSeconds as number) <= 7 * 86_400)) return null;
  if (!(row.since === null || typeof row.since === 'string' && Number.isFinite(Date.parse(row.since)))) return null;
  return { state: row.state as AiQueueState, ahead: row.ahead as number, etaSeconds: row.etaSeconds as number | null, since: row.since as string | null };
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

export function aiQueueText(kind: AiQueueKind, status: 'PENDING' | 'PROCESSING', queue: AiQueue | null, now = Date.now(),
  locale: AiQueueLocale = 'zh') {
  if (!queue) return fallback[locale][kind][status];
  const en = locale === 'en';
  if (queue.state === 'PAUSED' || queue.state === 'OFFLINE') {
    const time = queue.since ? taipeiTime(queue.since, now) : '';
    if (en) {
      const service = kind === 'photo' ? 'AI photo reading' : 'AI image generation';
      const what = queue.state === 'PAUSED' ? `${service} paused` : `Can't reach ${service}`;
      const end = queue.state === 'PAUSED' && kind === 'marketing' ? ' If it is not back within a day, this request stops and no use is counted.' : '';
      return `${what}${time ? ` since ${time} (Taipei)` : ''}; no restart time yet. It continues by itself when the service is back, no need to press again.${end}`;
    }
    const work = kind === 'photo' ? '辨識' : '生成';
    const what = queue.state === 'PAUSED' ? `AI ${kind === 'photo' ? '辨識' : '生圖'}暫停` : `連不上 AI ${kind === 'photo' ? '辨識' : '生圖'}服務`;
    // Chinese text keeps a space before a Latin word: 「19:28 起 AI 生圖暫停」, 「19:28 起連不上…」.
    const start = time ? `${time} 起${/^[A-Za-z]/.test(what) ? ' ' : ''}` : '';
    const end = queue.state === 'PAUSED' && kind === 'marketing' ? '超過一天沒有恢復，這次會停止，不扣次數。' : '';
    return `${start}${what}，恢復時間還不確定。恢復後會自動接著${work}，不用重新按。${end}`;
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
