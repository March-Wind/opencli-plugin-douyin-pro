import { cli, Strategy } from '@jackwener/opencli/registry';
import { executeComment } from './_shared/comment-ui.js';

cli({
    site: 'douyin',
    name: 'comment-reply',
    access: 'write',
    navigateBefore: false,
    description: '受控页面指定回复，仅限已确认的单次操作，不接受命令行提交',
    domain: 'www.douyin.com',
    strategy: Strategy.COOKIE,
    args: [
        { name: 'video', type: 'str', required: true, help: '视频 aweme id 或链接' },
        { name: 'nickname', type: 'str', required: true, help: '目标评论作者昵称' },
        { name: 'snippet', type: 'str', required: true, help: '仅兼容原参数，不能代替真实评论 ID' },
        { name: 'text', type: 'str', required: true, help: '回复正文（1-300 字）' },
    ],
    columns: ['status'],
    func: (page, args) => executeComment(page, args, true),
});
