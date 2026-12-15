import { CommandExecutionError } from '@jackwener/opencli/errors';
import { browserFetch } from './browser-fetch.js';
import { decimal, nextCursor } from './precise.js';

const LIST_URL = 'https://www.douyin.com/aweme/v1/web/comment/list/';

export async function* comments(page, video) {
    const visited = new Set(['0']);
    await page.goto('https://creator.douyin.com/');
    let cursor = '0';
    for (let hop = 0; hop < 10; hop += 1) {
        const params = new URLSearchParams({ aweme_id: video, cursor, count: '20', aid: '6383' });
        const data = await browserFetch(page, 'GET', LIST_URL + '?' + params, {
            headers: { referer: 'https://www.douyin.com/video/' + video },
        });
        if (!Array.isArray(data.comments)) throw new CommandExecutionError('Missing comment page');
        for (const raw of data.comments) {
            if (!raw || raw.aweme_id != null && decimal(raw.aweme_id) !== video) {
                throw new CommandExecutionError('Comment does not match the requested work');
            }
            yield raw;
        }
        if (![1, true, '1'].includes(data.has_more)) return;
        cursor = nextCursor(data.cursor, visited);
        if (!cursor) return;
    }
}
