import { AuthRequiredError, CommandExecutionError } from '@jackwener/opencli/errors';
import { normalizeCommentRow } from './normalize.js';
import { decimal, parseExact } from './precise.js';

export const replyPath = 'https://www.douyin.com/aweme/v1/web/comment/list/reply/';
const mismatch = () => new CommandExecutionError('Conflicting reply evidence');
const absent = value => value == null || value === '' || value === 0 || value === '0';

function relation(value) {
    if (absent(value)) return '';
    const id = decimal(value);
    if (!/^\d{10,25}$/.test(id)) throw mismatch();
    return id;
}

function fromPage(row, video, root) {
    if (!row || (row.aweme_id != null && decimal(row.aweme_id) !== video)) throw mismatch();
    const cid = relation(row.cid);
    const floor = relation(row.root_id);
    const reply_id = relation(row.reply_id);
    const reply_to_reply_id = relation(row.reply_to_reply_id);
    if (cid === root || floor && floor !== root || !floor && reply_id && reply_id !== root) throw mismatch();
    if (cid && [reply_id, reply_to_reply_id].includes(cid)) throw mismatch();
    return { ...normalizeCommentRow(row), cid, root_id: root, reply_id, reply_to_reply_id };
}

const identity = ['text', 'sec_uid', 'uid', 'reply_id', 'reply_to_reply_id'];
function compatible(left, right) {
    return identity.every(key => !left[key] || !right[key] || left[key] === right[key]);
}

// Only merge exact IDs. A visible row without one cannot be promoted to an
// addressable reply just because some other person wrote the same text.
export function replyWindow(video, root) {
    const known = new Map();
    const anonymous = new Map();
    function append(source, comments) {
        if (!Array.isArray(comments)) throw mismatch();
        const preview = [];
        for (const raw of comments) {
            const row = fromPage(raw, video, root);
            if (!row.cid) {
                if (row.text) preview.push(row);
                continue;
            }
            const prior = known.get(row.cid);
            if (prior && !compatible(prior, row)) throw mismatch();
            if (prior) {
                for (const key of identity) prior[key] ||= row[key];
            } else {
                known.set(row.cid, row);
            }
        }
        if (preview.length) anonymous.set(source, preview);
    }
    function rows() {
        const result = [...known.values()];
        for (const batch of anonymous.values()) {
            const additions = batch.filter(row => !result.some(other => compatible(row, other)));
            result.push(...additions);
        }
        return result;
    }
    return { append, rows };
}

function sameRequest(event, video, root) {
    if (event?.method !== 'GET' || !event.captureComplete || event.responseBodyTruncated) return false;
    let url;
    try { url = new URL(event.url); } catch { return false; }
    const matches = (key, expected) => url.searchParams.getAll(key).length === 1 && url.searchParams.get(key) === expected;
    return !url.username && !url.password && url.origin + url.pathname === replyPath &&
        matches('comment_id', root) && matches('item_id', video) &&
        (!url.searchParams.has('aweme_id') || matches('aweme_id', video));
}

export function capturedReplies(event, video, root) {
    if (!sameRequest(event, video, root)) return [];
    if ([401, 403].includes(event.responseStatus)) throw new AuthRequiredError('douyin', 'Reply access denied');
    if (event.responseStatus !== 200) throw new CommandExecutionError('Reply request failed');
    const raw = event.responsePreview;
    if (!raw || typeof raw !== 'string' || raw.length > 1048576) return [];
    let parsed;
    try {
        const content = raw.startsWith('base64:') ? Buffer.from(raw.slice(7), 'base64').toString('utf8') : raw;
        parsed = parseExact(content);
    } catch {
        return [];
    }
    if (parsed?.status_code !== 0) throw new CommandExecutionError('Reply request did not succeed');
    return parsed.comments;
}
