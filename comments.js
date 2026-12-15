/**
 * Douyin comments — list comments of a video via the www.douyin.com web API.
 *
 * Endpoint: GET /aweme/v1/web/comment/list/?aweme_id&cursor&count&aid=6383
 * (the same endpoint family the built-in user-videos command uses through
 * _shared/public-api.js, exposed here with full fields and pagination).
 *
 * Prerequisite: the bound Chrome profile must be logged into www.douyin.com
 * (the comment API answers empty for anonymous sessions).
 */
import { cli, Strategy } from '@jackwener/opencli/registry';
import { comments } from './_shared/comment-pages.js';
import { normalizeCommentRow, normalizeLimit, parseAwemeId } from './_shared/normalize.js';

cli({
    site: 'douyin',
    name: 'comments',
    access: 'read',
    description: '查询视频评论列表（补齐官方适配器缺失的评论读取）',
    domain: 'www.douyin.com',
    strategy: Strategy.COOKIE,
    args: [
        { name: 'video', type: 'str', required: true, help: '视频 aweme id 或 www.douyin.com/video/<id> 链接' },
        { name: 'limit', type: 'int', default: 20, help: '最多返回多少条评论（1-50，跨页自动收集）' },
    ],
    columns: ['cid', 'text', 'nickname', 'digg_count', 'reply_count', 'create_time', 'ip_label'],
    func: async (page, kwargs) => {
        const awemeId = parseAwemeId(kwargs.video);
        const limit = normalizeLimit(kwargs.limit);
        const rows = [];
        const seen = new Set();
        for await (const raw of comments(page, awemeId)) {
            const row = normalizeCommentRow(raw);
            if (!row?.cid || seen.has(row.cid)) continue;
            seen.add(row.cid);
            rows.push(row);
            if (rows.length >= limit) break;
        }
        return rows;
    },
});
