import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(__dirname, '../../..');
const REAL_VALUE = /FLICKR_(?:API_KEY|API_SECRET|OAUTH_TOKEN|OAUTH_TOKEN_SECRET)["']?\s*[:=]\s*[\\"']*(?:\d{8,}-)?[0-9a-f]{16,}/;

/** File and line only, so a failing run never prints the value itself. */
function findings(body: string, label: string): string[] {
    return body.split('\n').flatMap((line, index) => (REAL_VALUE.test(line) ? [`${label}:${index + 1}`] : []));
}

describe('settings and guides use example values', () => {
    it('finds no Flickr value written into a tracked file', () => {
        const files = execFileSync('git', ['ls-files', '-z'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 })
            .split('\0').filter(file => /(?:\.(?:json|m?[jt]sx?|cjs|ps1|sh|ya?ml|md|txt|toml)|(?:^|\/)\.env\S*)$/i.test(file));
        expect(files.length).toBeGreaterThan(0);
        const found = files.flatMap(file => {
            const full = path.join(ROOT, file);
            return fs.existsSync(full) ? findings(fs.readFileSync(full, 'utf8'), file) : [];
        });
        expect(found).toEqual([]);
    });

    it('recognises real shapes and accepts example values and environment reads', () => {
        const hex = '3f'.repeat(16);
        expect(findings(`FLICKR_API_KEY=${hex}`, 'x')).toEqual(['x:1']);
        expect(findings(`a\n"$env:FLICKR_API_SECRET=\\"${hex.slice(16)}\\""`, 'x')).toEqual(['x:2']);
        expect(findings(`FLICKR_OAUTH_TOKEN: '12345678901234567-${hex.slice(16)}'`, 'x')).toEqual(['x:1']);
        expect(findings('FLICKR_API_KEY=your-flickr-api-key\nconst key = process.env.FLICKR_API_KEY;', 'x')).toEqual([]);
    });
});
