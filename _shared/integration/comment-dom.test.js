import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { commentDOM } from '../comment-dom.js';

const chrome = process.env.CHROME_BIN || [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/chromium', '/usr/bin/google-chrome',
].find(existsSync);

const field = body => `<span data-e2e="comment-content">${body}</span>`;
const fallback = body => '<div><img>昵称</div><div>…</div>' +
    `<div>${body}</div><div>昨天 · 北京</div><button><img>回复</button>`;
const heart = '<img alt="[爱心]">';
const smile = '<img alt="[微笑]">';
const child = `<div data-e2e="comment-level-2">${field('楼内回复' + smile)}</div>`;
const cases = [
    ['two trailing labels from the API', field('能看到吗<img alt="[泣不成声]">' + heart), '能看到吗[泣不成声][爱心]'],
    ['images and text stay interleaved inside spans',
        field(`甲<span>${heart}乙<span>${smile}</span></span>丙${heart}`), '甲[爱心]乙[微笑]丙[爱心]'],
    ['emoji-only comment preserves repeats', field(smile + smile), '[微笑][微笑]'],
    ['plain text, Unicode and literal brackets', field('  示例 😺 [文字]  '), '示例 😺 [文字]'],
    ['only visible images in this comment',
        `<img alt="[头像]">${field('甲' + heart + '<span hidden>' + smile + '</span>')}${child}`, '甲[爱心]'],
    ['no partial quote from an unlabeled image', field('示例<img>'), ''],
    ['no partial quote from a non-emoji image', field('示例<img alt="头像">'), ''],
    ['ambiguous body fields must not fall back to a combined quote',
        fallback(field('甲') + field('乙')), ''],
    ['unmarked text between metadata lines', fallback('示例文本'), '示例文本'],
    ['hover-only menu separates the author from the unmarked body',
        '<div style="display:flex"><div>昵称</div><div style="opacity:0"><div>...</div></div></div>' +
        '<div><span>示例<span style="opacity:0">隐藏</span>' + heart + '</span></div><div>2天前 · 北京</div>', '示例[爱心]'],
    ['unmarked body excludes avatar, buttons and nested replies',
        fallback(`甲${heart}<span>乙${smile}</span>`) + child, '甲[爱心]乙[微笑]'],
];

// Chromium omits image alternative text from innerText. Run the serialized
// helper on every case in a single offline page with a fresh profile.
function extract() {
    const rows = cases.map(([, markup]) => `<div data-e2e="comment-item">${markup}</div>`);
    const page = `<!doctype html><meta charset="utf-8">
        <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'">
        ${rows.join('')}
        <script>
            const {content, normalize} = (${commentDOM})('7134567891234567890');
            const results = Array.from(document.querySelectorAll('body > div'), row => {
                const before = row.innerHTML;
                const text = normalize(content(row));
                return {text, unchanged: row.innerHTML === before};
            });
            document.body.textContent = JSON.stringify(results);
        </script>`;
    const profile = mkdtempSync(join(tmpdir(), 'comment-dom-'));
    try {
        const html = execFileSync(chrome, ['--headless=new', '--disable-background-networking',
            '--host-resolver-rules=MAP * ~NOTFOUND', '--no-first-run', '--disable-sync',
            '--user-data-dir=' + profile, '--dump-dom', 'data:text/html,' + encodeURIComponent(page)],
            { encoding: 'utf8', timeout: 20000, stdio: ['ignore', 'pipe', 'pipe'] });
        return JSON.parse(html.match(/<body>(.*?)<\/body>/s)[1]);
    } finally {
        rmSync(profile, { recursive: true, force: true });
    }
}

test('exact reply target text', { skip: !chrome && 'Set CHROME_BIN to a Chromium binary' }, async t => {
    const actual = extract();
    for (const [index, [name, , text]] of cases.entries()) {
        await t.test(name, () => assert.deepEqual(actual[index], {text, unchanged: true}));
    }
});
