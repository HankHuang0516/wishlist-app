// The words of a 贈物通知 (giftWatch.ts), shared by the push sender (pushOutbox.ts) and the email digest.
import { giftZone } from './discoveryCatalog';

export const giftTypeLabel = (type: string) => giftZone.children.find(c => c.id === type)?.label ?? '贈物';
export function giftPushText(count: number, newest: { type: string; title: string }) {
  const title = [...newest.title].slice(0, 40).join('');
  return count === 1 ? `贈物專區有新的${giftTypeLabel(newest.type)}：${title}` : `贈物專區有 ${count} 件你關注的新贈物，包括「${title}」`;
}
