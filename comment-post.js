import { cli, Strategy } from '@jackwener/opencli/registry';
import { executeComment } from './_shared/comment-ui.js';

cli({
    site: 'douyin',
    name: 'comment-post',
    access: 'write',
    navigateBefore: false,
    description: '受控页面作品评论，仅限已确认的单次操作，不接受命令行提交',
    domain: 'www.douyin.com',
    strategy: Strategy.COOKIE,
    args: [
        { name: 'video', type: 'str', required: true, help: '视频 aweme id 或 www.douyin.com/video/<id> 链接' },
        { name: 'text', type: 'str', required: true, help: '评论正文（1-300 字）' },
    ],
    columns: ['status'],
    func: (page, args) => executeComment(page, args, false),
});
