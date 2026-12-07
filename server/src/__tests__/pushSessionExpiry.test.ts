import { readdirSync, readFileSync, statSync } from 'fs';
import { join } from 'path';
import { deviceIsLive, liveDeviceWhere } from '../lib/pushDeviceRegistry';

// Hank 2026-12-07: a phone whose App sign-in had ended (「登入已失效」) kept showing that account's notices.
// A device counts only until its sign-in ends; every query choosing who receives a notice must say so.
describe('push devices count only while their sign-in lasts', () => {
  const now = new Date('2026-12-07T08:00:00Z');
  it('treats an ended, unknown or token-less registration as not receiving', () => {
    expect(deviceIsLive({ expoPushToken: 'ExpoPushToken[synthetic]', sessionExpiresAt: new Date(now.getTime() + 1000) }, now)).toBe(true);
    expect(deviceIsLive({ expoPushToken: 'ExpoPushToken[synthetic]', sessionExpiresAt: now }, now)).toBe(false);
    expect(deviceIsLive({ expoPushToken: 'ExpoPushToken[synthetic]', sessionExpiresAt: null }, now)).toBe(false);
    expect(deviceIsLive({ expoPushToken: null, sessionExpiresAt: new Date(now.getTime() + 1000) }, now)).toBe(false);
    expect(liveDeviceWhere(now)).toEqual({ expoPushToken: { not: null }, sessionExpiresAt: { gt: now } });
  });
  it('no server query picks receiving devices by token alone', () => {
    const files: string[] = [], walk = (dir: string) => { for (const name of readdirSync(dir)) { const path = join(dir, name);
      if (statSync(path).isDirectory()) { if (name !== '__tests__') walk(path); } else if (path.endsWith('.ts')) files.push(path); } };
    walk(join(__dirname, '..'));
    // A query that states the sign-in condition (sessionExpiresAt) made its choice, like the cleanup of ended ones. The ten-device
    // slot limit counts registrations, not who receives, and runs after that cleanup; it is the one other exception.
    const allowed = /sessionExpiresAt|tx\.pushDevice\.count\(\{where:\{userId,expoPushToken:\{not:null\}\}\}\)>=10/;
    const offenders = files.flatMap(file => readFileSync(file, 'utf8').split('\n').map((line, i) => ({ file, line, i }))
      .filter(({ line }) => /pushDevice\.(findMany|findFirst|count)/.test(line) && /expoPushToken\s*:\s*\{\s*not\s*:\s*null\s*\}/.test(line) && !allowed.test(line)))
      .map(({ file, i }) => `${file}:${i + 1}`);
    expect(offenders).toEqual([]);
    expect(files.length).toBeGreaterThan(50);
  });
});
