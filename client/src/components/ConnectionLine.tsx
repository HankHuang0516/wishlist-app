import { useEffect, useSyncExternalStore } from 'react';
import { getDisplayLocale } from '../utils/localization';

// How many screens are saying something about the connection themselves, so that the site-wide line below stays out of their way.
let speaking = 0;
const listeners = new Set<() => void>();
const change = (by: number) => { speaking += by; listeners.forEach(heard => heard()); };
const listen = (heard: () => void) => { listeners.add(heard); return () => { listeners.delete(heard); }; };
const listenOnline = (heard: () => void) => {
  window.addEventListener('online', heard); window.addEventListener('offline', heard);
  return () => { window.removeEventListener('online', heard); window.removeEventListener('offline', heard); };
};

const place = 'pointer-events-none top-[3.75rem] z-40 flex h-0 justify-center';
const Line = ({ text }: { text: string }) => <p role="status" className="h-fit max-w-[calc(100vw-1.5rem)] rounded-full bg-stone-800 px-3 py-0.5 text-center text-xs leading-5 text-white">{text}</p>;

/** One small line under the site's header while something already shown cannot be read again. It takes no room of its own, so
 *  coming and going moves nothing on the page, stays in view however far the page is scrolled, and lets taps through. */
export default function ConnectionLine({ text }: { text: string }) {
  const says = !!text;
  useEffect(() => { if (!says) return; change(1); return () => change(-1); }, [says]);
  return <div className={`sticky -mt-6 mb-6 ${place}`}>{says && <Line text={text}/>}</div>;
}

/** The same line on any page while the browser is offline, unless the page says so itself. */
export function OfflineLine() {
  const online = useSyncExternalStore(listenOnline, () => navigator.onLine), quiet = useSyncExternalStore(listen, () => speaking > 0);
  return online || quiet ? null : <div className={`fixed inset-x-0 ${place}`}><Line text={getDisplayLocale().startsWith('zh') ? '現在沒有網路' : 'You’re offline'}/></div>;
}
