import { isScamCaseUrl } from '../lib/scamCaseUrl';
import { getDisplayLocale } from '../utils/localization';

const say = (zh: string, en: string) => getDisplayLocale().startsWith('zh') ? zh : en;

/** Red 「疑似詐騙」 label linking to the scam record; renders nothing without a valid case URL.
 *  `detail` adds the （點看疑似詐騙紀錄） hint used on product pages. Only the label itself is
 *  nowrap; the hint is a separate wrappable segment so the English detail text cannot
 *  overflow narrow (320–412px) phone screens. */
export default function ScamLabel({ url, detail = false, className }: { url?: string | null; detail?: boolean; className?: string }) {
  if (!isScamCaseUrl(url)) return null;
  return <a href={url} target="_blank" rel="noreferrer" aria-label={say('疑似詐騙警示，查看疑似詐騙紀錄', 'Suspected scam warning, view the suspected scam record')}
    className={className} style={{ color: '#c40000', fontWeight: 800, ...(detail ? { fontSize: '1.1rem' } : {}) }}
    onClick={event => event.stopPropagation()}><span style={{ whiteSpace: 'nowrap' }}>{say('疑似詐騙', 'Suspected scam')}</span>{detail ? <span>{say('（點看疑似詐騙紀錄）', ' (view suspected scam record)')}</span> : null}</a>;
}
