// One read-only expansion at a time. An exact author and full quote may locate
// a preview, but never grant the right to write to that person.
export function readThread({ video, root, author, quote, more, previous }, helpers) {
    const { all, own, rows, body, card, belongs, restricted, cid, parent, content, identity, normalize } = helpers(video);
    if (restricted()) return { blocked: true };
    const roots = rows().filter(row => row.dataset.e2e === 'comment-item' && !parent(row));
    const exact = roots.filter(row => cid(row) === root);
    const choices = exact.length ? exact : roots.filter(row => !cid(row) && author && quote &&
        identity(row).sec_uid === author && normalize(content(row)) === normalize(quote));
    if (choices.length > 1) return { conflict: true };
    if (!choices.length) {
        const [list] = all(document, '[data-e2e="comment-list"]');
        if (roots.length && list) list.scrollBy(0, Math.max(list.clientHeight * 0.75, 100));
        return { waiting: true };
    }
    const [floor] = choices;
    const speaker = identity(floor).sec_uid;
    if (!belongs(floor) || (speaker && author && speaker !== author)) return { conflict: true };
    const result = [];
    for (const row of all(floor, card)) {
        if (parent(row) !== floor) continue;
        const data = row.dataset;
        if (!belongs(row) || [data.rootCommentId, data.rootId].some(value => value && value !== root)) {
            return { conflict: true };
        }
        const text = content(row);
        if (!text) continue;
        result.push({
            cid: exact.length ? cid(row) : '', text, user: identity(row),
            reply_to_reply_id: exact.length ? data.replyToId || data.replyTo || '' : '',
        });
    }
    const snapshot = { rows: result };
    if (result.length >= more) return snapshot;
    const labels = own(floor, 'button,span,div').filter(el =>
        !el.children.length && !el.closest('a,form,:disabled,[aria-disabled=true],[contenteditable=true]') &&
        !el.closest(body) && (exact.length || el.closest('button[type=button]')) && belongs(el));
    const available = labels.filter(el => /^展开\s*[1-9]\d*\s*条回复$/.test(el.innerText.trim()) ||
        (el.innerText.trim() === '展开更多' && result.length && labels.some(a => a.innerText.trim() === '收起')));
    if (available.length !== 1) return snapshot;
    const [button] = available;
    // Never expand twice while the previous render is still in flight.
    const marker = JSON.stringify([button.innerText.trim(), result.length, result.map(row => row.cid)]);
    if (previous && (previous === marker || button.innerText.trim() !== '展开更多')) return snapshot;
    button.scrollIntoView({ block: 'center', behavior: 'instant' });
    const rect = button.getBoundingClientRect();
    const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
    if (hit !== button && !hit?.closest('button')?.contains(button)) return snapshot;
    button.click();
    return { ...snapshot, marker };
}
