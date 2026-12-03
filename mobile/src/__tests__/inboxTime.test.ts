import {readFileSync} from 'node:fs';
import {expect,it} from 'vitest';
import {inboxTime} from '../inboxTime';

const now=new Date('2026-12-03T03:00:00Z'); // 12/3 11:00 Taipei
it('shows Taiwan time: today, yesterday, this year and older',()=>{
 expect(inboxTime('2026-12-02T16:30:00Z',now)).toBe('00:30');      // 12/3 00:30 Taipei
 expect(inboxTime('2026-12-02T15:59:00Z',now)).toBe('昨天 23:59');  // 12/2 23:59 Taipei
 expect(inboxTime('2026-11-30T06:05:00Z',now)).toBe('11/30 14:05');
 expect(inboxTime('2025-12-31T17:00:00Z',now)).toBe('1/1 01:00');  // 2026/1/1 01:00 Taipei
 expect(inboxTime('2025-12-31T15:00:00Z',now)).toBe('2025/12/31');
 expect(inboxTime(undefined,now)).toBe('');expect(inboxTime('not a time',now)).toBe('');
});
it('both inbox sections show the time',()=>{
 const list=readFileSync(new URL('../ChatInboxList.tsx',import.meta.url),'utf8');
 expect(list).toMatch(/time = inboxTime\(thread\.activityAt\)/);expect(list).toMatch(/inboxTime\(room\.lastMessageAt\)/);
 expect(list).not.toMatch(/toLocaleTimeString/);
});
