import { cli, Strategy } from '@jackwener/opencli/registry';
import { ArgumentError, CommandExecutionError, EmptyResultError } from '@jackwener/opencli/errors';
import { comments } from './_shared/comment-pages.js';
import { commentDOM } from './_shared/comment-dom.js';
import { readThread } from './_shared/reply-page.js';
import { capturedReplies, replyPath, replyWindow } from './_shared/reply-rows.js';
import { normalizeLimit, parseAwemeId, parseCommentId } from './_shared/normalize.js';
import { unwrapEvaluateResult } from './_shared/evaluate-result.js';

async function resolveRoot(page, video, root) {
    for await (const row of comments(page, video)) {
        if (String(row.cid) === root) return row;
    }
    throw new ArgumentError('Root comment not found within the bounded comment window');
}

async function expand(page, parent, video, root, limit, window) {
    await page.goto('https://www.douyin.com/video/' + video);
    const capture = await page.startNetworkCapture?.(replyPath);
    const request = { video, root, author: parent.user?.sec_uid, quote: parent.text, more: limit };
    let previous = null, idle = 0, seen = 0;
    for (let turn = 0; turn < 30 && idle < 6; turn++) {
        const args = JSON.stringify({ ...request, previous });
        const code = `(${readThread})(${args},${commentDOM})`;
        const result = unwrapEvaluateResult(await page.evaluateOnce(code));
        if (!result || result.blocked || result.conflict) throw new CommandExecutionError('Reply target unavailable');
        if (capture) {
            const events = await page.readNetworkCapture({ retainIncomplete: true });
            for (const event of events) window.append('capture', capturedReplies(event, video, root));
        }
        if (result.rows) window.append('visible', result.rows);
        const size = window.rows().length;
        if (size >= limit || (size && !previous && !result.marker)) break;
        if (result.marker) previous = result.marker;
        if (result.marker || size > seen) idle = 0;
        else if (!result.waiting || turn >= 10) idle += 1;
        seen = size;
        await new Promise(resolve => setTimeout(resolve, 300));
    }
}

cli({
    site: 'douyin',
    name: 'comment-replies',
    access: 'read',
    description: '读取指定根评论下的回复，保留可核对的标识和仅供展示的缺失字段',
    domain: 'www.douyin.com',
    strategy: Strategy.COOKIE,
    args: [
        { name: 'video', type: 'str', required: true, help: '视频 aweme id 或 www.douyin.com/video/<id> 链接' },
        { name: 'comment-id', type: 'str', required: true, help: '评论 cid（来自 opencli douyin comments 输出）' },
        { name: 'limit', type: 'int', default: 20, help: '最多返回多少条回复（1-50）' },
    ],
    columns: ['cid', 'text', 'nickname', 'digg_count', 'reply_count', 'create_time', 'ip_label'],
    func: async (page, kwargs) => {
        const video = parseAwemeId(kwargs.video);
        const root = parseCommentId(kwargs['comment-id']);
        const limit = normalizeLimit(kwargs.limit);
        const parent = await resolveRoot(page, video, root);
        const window = replyWindow(video, root);
        window.append('embedded', parent.reply_comment || []);
        const count = parent.reply_comment_total;
        if (!window.rows().length && count === 0) return [];
        const goal = Number.isSafeInteger(count) && count > 0 ? Math.min(limit, count) : limit;
        if (window.rows().length < goal) await expand(page, parent, video, root, goal, window);
        const rows = window.rows().slice(0, limit);
        if (!rows.length) throw new EmptyResultError('Reply window has no verifiable rows');
        return rows;
    },
});
