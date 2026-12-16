// Serialized into the work tab. Read only the visible comment card's own fields.
export function commentDOM(work) {
    const card = '[data-e2e="comment-item"],[data-e2e="comment-level-2"],[data-e2e="comment-reply-item"]';
    const body = '[data-e2e="comment-content"],[data-e2e="comment-text"],.comment-content';
    const normalize = value => (value || '').trim().replace(/\s+/gu, ' ');
    const label = el => normalize(el.innerText || el.getAttribute('aria-label') || el.title);
    const only = list => list.length === 1 ? list[0] : null;
    const visible = el => el.getClientRects().length && !el.closest('[hidden],[inert],[aria-hidden="true"]') &&
        el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
    const all = (parent, selector) => Array.from(parent.querySelectorAll(selector)).filter(visible);
    const rows = () => all(document, card);
    const own = (row, selector) => all(row, selector).filter(el => el.closest(card) === row);
    const belongs = el => {
        for (let item = el; item; item = item.parentElement) {
            if (item.dataset.awemeId && item.dataset.awemeId !== work) return false;
        }
        return true;
    };
    const profile = link => /^https:\/\/www\.douyin\.com\/user\/(MS4wLjABAAAA[\w-]{8,180}|self)\/?$/
        .exec(link.href.split(/[?#]/)[0])?.[1] || '';
    function cid(row) {
        const values = [row.dataset.cid, row.dataset.commentId, row.id].filter(Boolean)
            .map(s => /^(?:comment[-_]?)?(\d{10,25})$/.exec(s)?.[1]).filter(Boolean);
        for (const tip of row.querySelectorAll('div[id^="tooltip_"]')) {
            const id = /^tooltip_([1-9]\d{9,24})$/.exec(tip.id)?.[1];
            if (id && tip.closest(card) === row) values.push(id);
        }
        return only([...new Set(values)]) || '';
    }
    function parent(row) {
        let ancestor = row.parentElement?.closest(card);
        while (ancestor?.parentElement?.closest(card)) ancestor = ancestor.parentElement.closest(card);
        return ancestor || null;
    }
    // The author's profile link may include a separate badge. Reply editors
    // quote only the visible name. Never strip a suffix from a plain nickname.
    function nickname(link) {
        const [name, badge] = link.children;
        if (link.children.length === 2 && name.localName === 'span' && badge.localName === 'div' &&
            visible(name) && visible(badge) && label(badge) === '作者' &&
            normalize(badge.textContent) === '作者' &&
            label(link) === normalize(label(name) + ' 作者')) return label(name);
        return label(link);
    }
    function identity(row) {
        const links = own(row, 'a[href*="/user/"]').filter(a => !a.closest(body));
        const ids = new Set(links.map(profile));
        const names = new Set(links.map(nickname).filter(Boolean));
        return { sec_uid: only([...ids]) || '', nickname: only([...names]) || '' };
    }
    // innerText drops inline emoji. Preserve their position and never infer
    // a missing label from the expected quote or from another comment.
    const unknownImage = '\u0000';
    const menu = /^(?:…|\.\.\.)$/;
    function rendered(node, unmarked = false) {
        if (node.nodeType === 3) return node.data;
        if (node.nodeType !== 1 || node.matches(card)) return '';
        if (!visible(node)) {
            // On unmarked cards the overflow menu is transparent until hover.
            // Treat only its layout marker as a boundary, never as body text.
            const separator = unmarked && node.getClientRects().length &&
                node.checkVisibility({ visibilityProperty: true }) && menu.test(normalize(node.innerText));
            return separator ? '\n…\n' : '';
        }
        if (node.localName === 'br') return '\n';
        if (node.localName === 'img') {
            return /^\[[^\[\]\s]{1,40}\]$/u.test(node.alt) ? node.alt : unknownImage;
        }
        const text = Array.from(node.childNodes, child => rendered(child, unmarked)).join('');
        const block = /^(block|flex|grid|list-item|table-row)$/.test(getComputedStyle(node).display);
        return block ? '\n' + text + '\n' : text;
    }
    function quote(text) {
        return text.includes(unknownImage) ? '' : text.trim();
    }
    const renderedText = element => quote(rendered(element));
    function content(row) {
        const fields = own(row, body);
        if (fields.length > 1) return '';
        if (fields.length) return renderedText(fields[0]);
        const text = Array.from(row.childNodes, child => rendered(child, true)).join('');
        const lines = text.split('\n').map(normalize).filter(Boolean);
        const start = lines.findIndex(value => menu.test(value));
        const end = lines.findIndex((value, i) => i > start &&
            /^(?:刚刚|昨天|前天|\d+\s*(?:秒|小时|分钟|天|周|个月|月|年)前|(?:\d{4}-)?\d{1,2}-\d{1,2})(?:[ ·]|$)/.test(value));
        return start > 0 && end > start ? quote(lines.slice(start + 1, end).join(' ')) : '';
    }
    function expandControl(floor, known, count) {
        const labels = own(floor, 'button,span,div').filter(el =>
            !el.children.length && !el.closest('a,form,:disabled,[aria-disabled=true],[contenteditable=true]') &&
            !el.closest(body + ',[data-e2e="comment-send"],.comment-input-inner-container,[data-e2e="comment-input"]') && (known || el.closest('button[type=button]')) && belongs(el));
        const available = labels.filter(el => /^展开\s*[1-9]\d*\s*条回复$/.test(el.innerText.trim()) ||
            (el.innerText.trim() === '展开更多' && count && labels.some(a => a.innerText.trim() === '收起')));
        return only(available);
    }
    const restricted = () => location.origin !== 'https://www.douyin.com' ||
        new URLSearchParams(location.search).has('modal_id') ||
        !['/video/' + work, '/note/' + work].includes(location.pathname.replace(/\/$/, '')) ||
        all(document, '#login-btn,.login-modal,.login-container,[class*="login-mask"],iframe[src*="captcha"]').length ||
        /验证码中间页|请完成安全验证|拖动滑块|安全校验|请先登录|请登录后|操作太频繁|访问频次异常|无法评论|评论已关闭/.test(document.title + ' ' + document.body.innerText);
    return { card, body, normalize, label, only, all, own, rows, belongs, profile, cid, parent, identity, content, renderedText, expandControl, restricted };
}
