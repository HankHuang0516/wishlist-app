import { READ_COPY, type Wake } from '../../../mobile/shared/readRetry';
import { getDisplayLocale } from '../utils/localization';

/** The browser is online again, or this tab is in front again. */
export const pageWake: Wake = {
  listen(again) {
    const shown = () => { if (pageWake.showing()) again(); };
    window.addEventListener('online', again);
    document.addEventListener('visibilitychange', shown);
    return () => { window.removeEventListener('online', again); document.removeEventListener('visibilitychange', shown); };
  },
  showing: () => document.visibilityState !== 'hidden',
};

export const readText = (key: keyof typeof READ_COPY) => READ_COPY[key][getDisplayLocale().startsWith('zh') ? 0 : 1];
export * from '../../../mobile/shared/readRetry';
