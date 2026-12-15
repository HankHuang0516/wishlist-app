import { isScamCaseUrl } from '../lib/scamCaseUrl';

/** Red 「詐騙」 label linking to the scam record; renders nothing without a valid case URL.
 *  `detail` adds the （點看詐騙紀錄） hint used on product pages. */
export default function ScamLabel({ url, detail = false, className }: { url?: string | null; detail?: boolean; className?: string }) {
  if (!isScamCaseUrl(url)) return null;
  return <a href={url} target="_blank" rel="noreferrer" aria-label="詐騙警示，查看詐騙紀錄"
    className={className} style={{ color: '#c40000', fontWeight: 800, ...(detail ? { fontSize: '1.1rem' } : {}) }}
    onClick={event => event.stopPropagation()}>詐騙{detail ? '（點看詐騙紀錄）' : ''}</a>;
}
