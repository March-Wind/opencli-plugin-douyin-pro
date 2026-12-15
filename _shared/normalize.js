import { decimal } from './precise.js';
import { ArgumentError } from '@jackwener/opencli/errors';

export const AWEME_ID_PATTERN = /^\d{15,20}$/;
export const SEC_UID_PATTERN = /^MS4wLjABAAAA[A-Za-z0-9_-]{8,}$/;
export const COMMENT_LIMIT_MAX = 50;
export const COMMENT_LIMIT_DEFAULT = 20;

/**
 * Accept a raw aweme id, a www.douyin.com/video/<id> URL or a /note/<id> URL;
 * reject nicknames, share short links (v.douyin.com needs `douyin detail`
 * first, which knows how to follow them) and anything non-numeric.
 */
export function parseAwemeId(input) {
    const raw = typeof input === 'string' ? input.trim() : decimal(input);
    if (!raw) throw new ArgumentError('aweme id is required');
    if (AWEME_ID_PATTERN.test(raw)) return raw;
    let url;
    try { url = new URL(raw); } catch { /* plain invalid input */ }
    if (url?.origin === 'https://www.douyin.com' && !url.username && !url.password) {
        const id = /^\/(?:video|note)\/(\d{15,20})\/?$/.exec(url.pathname)?.[1];
        const modals = url.searchParams.getAll('modal_id');
        if (id && (!modals.length || (modals.length === 1 && id === modals[0]))) return id;
    }
    throw new ArgumentError('Input is not a Douyin aweme id', 'Use a decimal id or an exact HTTPS work URL.');
}

export function parseCommentId(input) {
    const raw = typeof input === 'string' ? input.trim() : decimal(input);
    if (!/^\d{10,25}$/.test(raw)) {
        throw new ArgumentError('Input is not a Douyin comment id', 'Expected the numeric comment cid as shown by `opencli douyin comments`.');
    }
    return raw;
}

export function normalizeLimit(raw, { max = COMMENT_LIMIT_MAX, def = COMMENT_LIMIT_DEFAULT } = {}) {
    const value = raw === undefined || raw === null || raw === '' ? def : Number(raw);
    if (!Number.isFinite(value) || !Number.isInteger(value) || value < 1 || value > max) {
        throw new ArgumentError(`limit must be an integer between 1 and ${max}, got ${JSON.stringify(raw)}`);
    }
    return value;
}

export function isoFromUnix(seconds) {
    const n = Number(seconds);
    if (!Number.isFinite(n) || n <= 0) return '';
    return new Date(n * 1000).toISOString();
}

/** Normalize one raw comment object from /aweme/v1/web/comment/list[/reply]. */
export function normalizeCommentRow(comment) {
    if (!comment || typeof comment !== 'object') return null;
    return {
        cid: decimal(comment.cid),
        text: comment.text ?? '',
        nickname: comment.user?.nickname ?? '',
        uid: decimal(comment.user?.uid),
        sec_uid: comment.user?.sec_uid ?? '',
        digg_count: comment.digg_count ?? 0,
        reply_count: comment.reply_comment_total ?? 0,
        create_time: isoFromUnix(comment.create_time),
        ip_label: comment.ip_label ?? '',
    };
}

/** Normalize one raw aweme object from the web list endpoints. */
export function normalizeAwemeRow(aweme) {
    if (!aweme || typeof aweme !== 'object') return null;
    return {
        aweme_id: decimal(aweme.aweme_id),
        desc: aweme.desc ?? '',
        author: aweme.author?.nickname ?? '',
        create_time: isoFromUnix(aweme.create_time),
        duration: aweme.duration ?? 0,
        digg_count: aweme.statistics?.digg_count ?? 0,
        comment_count: aweme.statistics?.comment_count ?? 0,
        play_count: aweme.statistics?.play_count ?? 0,
        share_count: aweme.statistics?.share_count ?? 0,
        collect_count: aweme.statistics?.collect_count ?? 0,
    };
}

/** Normalize one raw follow relation object from /aweme/v1/web/user/following/list. */
export function normalizeFollowingRow(item) {
    if (!item || typeof item !== 'object') return null;
    return {
        uid: decimal(item.user?.uid),
        sec_uid: item.user?.sec_uid ?? '',
        nickname: item.user?.nickname ?? '',
        signature: item.user?.signature ?? '',
        follower_count: item.user?.follower_count ?? 0,
    };
}
