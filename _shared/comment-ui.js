import { randomUUID } from 'node:crypto';
import { ArgumentError, CommandExecutionError } from '@jackwener/opencli/errors';
import { parseAwemeId, parseCommentId, SEC_UID_PATTERN } from './normalize.js';
import { commentDOM } from './comment-dom.js';

function checkedTarget(page, args, reply) {
    const native = page?.insertOnce !== undefined;
    const required = native ? ['senderId', 'insertOnce', 'clickOnce'] : ['senderId', 'evaluateOnce', 'submitOnce'];
    if (!required.every(key => typeof page?.[key] === 'function')) {
        throw new ArgumentError('This action requires a confirmed, single-use work tab');
    }
    const { video, work_id, url, text, sender, uid, comment_id, original, parent_id = '' } = args;
    if (typeof video !== 'string' || parseAwemeId(video) !== work_id ||
        !['video', 'note'].some(route => url === 'https://www.douyin.com/' + route + '/' + work_id) ||
        typeof sender !== 'string' || !SEC_UID_PATTERN.test(sender) || sender.length > 192 ||
        typeof text !== 'string' || !text || text.trim() !== text || text.length > 300 ||
        /[\x00-\x09\x0b-\x1f\ud800-\udfff]/u.test(text) ||
        (native && /[\n\x7f-\x9f\u2028\u2029]/u.test(text))) {
        throw new ArgumentError('Invalid confirmed work, sender or text');
    }
    const target = { work_id, url, text, sender };
    if (!reply) {
        if (comment_id || parent_id || uid || original) throw new ArgumentError('Unexpected reply target');
        return target;
    }
    if (typeof parent_id !== 'string' || parseCommentId(comment_id) !== comment_id || typeof uid !== 'string' || !SEC_UID_PATTERN.test(uid) || uid === sender ||
        typeof original !== 'string' || !original.trim() ||
        (parent_id && (parseCommentId(parent_id) !== parent_id || parent_id === comment_id))) {
        throw new ArgumentError('Invalid confirmed reply target');
    }
    return { ...target, uid, comment_id, original, parent_id };
}

// A private tab is prepared once. Keep only element references until the bridge
// grants a single submission. A new document, replaced row or edited draft fails closed.
async function compose(target, key, commit, helpers) {
    const { sender, text, url, uid, original, comment_id, parent_id } = target;
    const { all, own, only, card, body, normalize, label, profile, identity, cid,
        content, renderedText, rows, parent, belongs, expandControl, restricted } = helpers(target.work_id);
    const note = url === 'https://www.douyin.com/note/' + target.work_id;
    const pause = () => new Promise(resolve => setTimeout(resolve, 160));
    const stop = reason => ({ status: 'manual', reason });
    const forms = () => all(document, '.comment-input-inner-container,[data-e2e="comment-input"]');
    const enabled = el => el && !el.closest('a,form,:disabled,[aria-disabled="true"],[readonly],.disabled,.gray');
    const value = input => input.isContentEditable ? input.innerText : input.value;
    const inputSelector = '[contenteditable="true"],textarea,input[type="text"]';
    const ownText = () => rows().some(row => identity(row).sec_uid === sender && normalize(content(row)) === normalize(text));

    function account() {
        const nav = 'nav,aside,header,[role="navigation"],[data-e2e*="nav"],[data-e2e*="sidebar"],.side-bar,.sidebar,.side-content,.channel-list,.side-bar-component';
        const links = all(document, 'a[href*="/user/"]').filter(a => a.closest(nav) && /^(我|我的|我的主页|个人主页|Me|Profile)$/i.test(label(a)));
        return links.length && links.every(link => ['self', sender].includes(profile(link)));
    }
    const valid = () => !restricted() && location.origin + location.pathname.replace(/\/$/, '') === url && account();

    // Desktop notes can mount an invisible copy of the thread before the
    // actual panel opens. Never toggle a visible editor or a second panel.
    async function openNotePanel() {
        if (forms().length || rows().length) return true;
        const icon = 'div[data-e2e="feed-comment-icon"]';
        for (let wait = 0; wait < 12 && !all(document, icon).length; wait++) {
            await pause();
            if (!valid()) return false;
            if (forms().length || rows().length) return true;
        }
        const button = only(all(document, icon));
        const main = only(all(document, 'main'));
        if (!main || !main.contains(button) || !enabled(button) || !belongs(button) ||
            button.closest('button,[contenteditable]') || !valid()) return false;
        const box = button.getBoundingClientRect();
        if (!button.contains(document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)))
            return false;
        button.click();
        for (let wait = 0; wait < 18; wait++) {
            await pause();
            if (!valid() || !main.isConnected) return false;
            const form = only(forms());
            if (form) return main.contains(form) && belongs(form);
        }
        return false;
    }

    function exactRow() {
        const row = only(rows().filter(item => cid(item) === comment_id));
        if (!row || !belongs(row) || identity(row).sec_uid !== uid || normalize(content(row)) !== normalize(original)) return null;
        const root = parent(row);
        if (!parent_id) return !root && row.dataset.e2e === 'comment-item' ? row : null;
        if ([row.dataset.rootId, row.dataset.rootCommentId].some(id => id && id !== parent_id)) return null;
        return root && root === floor() ? row : null;
    }

    function floor() {
        const root = only(rows().filter(item => cid(item) === parent_id));
        return root && root.dataset.e2e === 'comment-item' && !parent(root) && belongs(root) ? root : null;
    }

    // The 15 s bridge deadline includes editor preparation. Wait for actual
    // progress, never repeat a pending expansion or try a different floor.
    const until = Date.now() + 10000;
    async function changed(check) {
        for (let wait = 0; wait < 10 && Date.now() < until; wait++) {
            await pause();
            if (!valid()) return false;
            if (check()) return true;
        }
        return false;
    }

    async function reveal() {
        const roots = () => rows().filter(item => !parent(item));
        const children = root => all(root, card).filter(item => parent(item) === root);
        const seen = new Set();
        let opened = false;
        for (let hop = 0; hop < 40 && Date.now() < until; hop++) {
            const list = rows();
            if (list.some(item => cid(item) === comment_id)) return;
            if (forms().length > 1 || !forms().every(clean)) return stop('editor');
            if (!valid()) return stop('target');
            if (parent_id && list.some(item => cid(item) === parent_id)) {
                const root = floor();
                if (!root) return stop('target');
                const count = children(root).length;
                const control = expandControl(root, true, count);
                if (!control || !enabled(control) || (opened && label(control) !== '展开更多')) return stop('target');
                control.scrollIntoView({ block: 'center', behavior: 'instant' });
                const r = control.getBoundingClientRect();
                const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
                if (!control.contains(hit) || floor() !== root || !valid() ||
                    expandControl(root, true, count) !== control) return stop('target');
                control.click();
                opened = true;
                if (!await changed(() => root === floor() && children(root).length > count)) return stop('target');
            } else {
                const last = roots().at(-1);
                const marker = last && (cid(last) || last);
                if (opened || !last || !belongs(last) || seen.has(marker)) return stop('target');
                seen.add(marker);
                last.scrollIntoView({ block: 'start', behavior: 'instant' });
                if (!await changed(() => roots().at(-1) !== last)) return stop('target');
            }
        }

    }

    function active(row) {
        const items = forms();
        const inline = row && items.filter(form => form.closest(card) === row);
        const form = only(inline?.length ? inline : items);
        if (!form || !belongs(form) || form.closest('a,form') || (form.closest(card) && form.closest(card) !== row)) return null;
        if (items.some(item => item !== form && (all(item, inputSelector).length || !clean(item)))) return null;
        const input = only(all(form, inputSelector));
        return enabled(input) && belongs(input) ? { form, input } : null;
    }

    function attachment(form) {
        return [...form.querySelectorAll('input[type="file"]')].some(item => item.files.length) ||
            all(form, 'img,video,[data-attachment],[contenteditable="false"]').length > 0;
    }
    function replyIds(scope) {
        const marks = [scope, ...all(scope, '[data-reply-to],[data-reply-to-id],[data-reply-comment-id]')];
        return marks.flatMap(el => [el.dataset.replyTo, el.dataset.replyToId, el.dataset.replyCommentId]).filter(Boolean);
    }
    // Desktop notes keep the ordinary placeholder. A separate quote and a
    // single selected control must agree with the exact row on every check.
    function noteMode(form, row, ids) {
        const selected = rows().flatMap(item => own(item, 'button,span,div,[role="button"]')
            .filter(el => !el.children.length && !el.closest(body) && label(el) === '回复中'));
        const container = form.closest('.comment-input-container');
        const siblings = container ? all(form.parentElement, ':scope > div').filter(el => el !== form) : [];
        if (!selected.length && !siblings.length) return null;
        const banner = only(siblings);
        if (!row || !banner || !belongs(banner) || form.previousElementSibling !== banner ||
            !container.parentElement?.contains(row) || only(selected)?.closest(card) !== row) return false;
        const name = identity(row).nickname;
        const text = normalize(renderedText(banner));
        if (!name || text !== normalize('回复@' + name + ': ' + original)) return false;
        const explicit = ids.concat(replyIds(banner));
        if (explicit.some(id => id !== comment_id)) return false;
        return explicit.length ? 'banner-id' : 'banner';
    }
    function mode({ form, input }, row, retained) {
        const ids = replyIds(form);
        const prompts = [input.placeholder, input.dataset.placeholder, input.getAttribute('aria-label'),
            ...all(form, '.reply-to,.reply-target,[data-e2e="reply-target"],.public-DraftEditorPlaceholder-inner').map(label)]
            .map(normalize);
        const labels = prompts.filter(s => /^回复/.test(s));
        if (note && !form.closest(card)) {
            const selection = noteMode(form, row, ids);
            if (selection !== null) {
                if (labels.length || (retained && retained !== selection)) return false;
                return selection;
            }
        }
        if (retained === 'banner' || retained === 'banner-id') return false;
        if (!row) return !ids.length && !labels.length;
        if (prompts.some(s => /^(?:留下你的精彩评论|说点什么|发表评论)/.test(s))) return false;
        if (retained === 'id' && !ids.length) return false;
        if (ids.some(id => id !== comment_id)) return false;
        const name = identity(row).nickname;
        if (labels.some(s => !name || s.replace(/^回复\s*@?\s*/, '').replace(/\s*[：:]$/, '') !== name)) return false;
        if (ids.length) return 'id';
        // A DraftJS placeholder may disappear on input. The inline editor must
        // stay attached to the same row and must never lose an explicit ID.
        return form.closest(card) === row && (labels.length || retained === 'inline') && 'inline';
    }
    function clean(form) {
        if (attachment(form) || !belongs(form)) return false;
        const inputs = all(form, inputSelector);
        if (inputs.length > 1) return false;
        const [input] = inputs;
        if (input && value(input).trim()) return false;
        return mode({ form, input: input || form }, null);
    }

    function folded() {
        if (!forms().length) return only(all(document, '[data-e2e="comment-icon"]'));
        const form = only(forms());
        if (!form?.matches('.comment-input-inner-container') || !only(all(form, ':scope > .commentInput-right-ct'))) return null;
        if (all(form, inputSelector).length) return null;
        return only(all(form, ':scope > div:not(.commentInput-right-ct) > span')
            .filter(el => !el.children.length && label(el) === '留下你的精彩评论吧'));
    }
    function replyControl(row) {
        return only(own(row, 'button,[role="button"],span,div').filter(el =>
            !el.children.length && label(el) === '回复' && !el.closest(body) && enabled(el) && belongs(el)));
    }
    function enter(input) {
        input.focus();
        if (document.activeElement !== input || value(input).trim()) return false;
        if (input.isContentEditable && input.classList.contains('public-DraftEditor-content')) {
            const clipboardData = new DataTransfer();
            clipboardData.setData('text/plain', text);
            input.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
        } else if (input.isContentEditable) {
            return document.execCommand('insertText', false, text);
        } else {
            const prototype = input.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
            Object.getOwnPropertyDescriptor(prototype, 'value').set.call(input, text);
            input.dispatchEvent(new InputEvent('input', { inputType: 'insertText', data: text, bubbles: true }));
        }
        return true;
    }
    function arrows(form) {
        const arrow = 'M17.5 30C23.851 30 29 24.851 29 18.5S23.851 7 17.5 7 6 12.149 6 18.5 11.149 30 17.5 30zm-5.16-13.883';
        return all(form, ':scope > .commentInput-right-ct > div > span:last-child > svg[viewBox="0 0 36 36"] path[d^="' + arrow + '"]')
            .map(path => path.closest('span'));
    }
    function submit(form, hidden) {
        const options = all(form, 'button,[role="button"],[data-e2e="comment-send"]')
            .filter(el => el.dataset.e2e === 'comment-send' || /^(发布|发送)$/.test(label(el)));
        const icons = arrows(form);
        if (icons.length) return hidden && !options.length ? only(icons) : null;
        if (options.length || form.closest(card)) return only(options);
        return only(all(document, '[data-e2e="comment-send"]').filter(el => !el.closest(card)));
    }
    function bound(state) {
        const { row, form, input, index, initial } = state;
        if (!valid() || ownText() || attachment(form)) return false;
        if (row && (exactRow() !== row || rows().indexOf(row) !== index)) return false;
        const current = active(row);
        return current?.input === input && current.form === form && mode(current, row, initial);
    }
    function ready(state) {
        const { form, input, button, hidden } = state;
        return bound(state) && value(input) === text && enabled(button) && belongs(button) &&
            submit(form, hidden) === button;
    }
    function keep(state) {
        Object.defineProperty(window, key, { value: state, configurable: true });
        setTimeout(() => { if (window[key] === state) delete window[key]; }, 15000);
        return { status: 'prepared' };
    }
    function nativeInput(state) {
        const { form, input, hidden } = state;
        const empty = () => value(input) === '' || (input.isContentEditable && !input.textContent);
        const focused = () => !document.hidden && document.activeElement === input && bound(state);
        input.focus();
        if (!focused() || !empty()) return stop('editor');
        const guard = new AbortController();
        let typed = false, invalid = false;
        window.addEventListener('beforeinput', event => {
            try {
                if (!typed && !invalid && event.isTrusted && !event.isComposing && event.target === input &&
                    event.inputType === 'insertText' && event.data === text && focused() && empty()) {
                    typed = true;
                    return;
                }
            } catch { /* A broken guard must still cancel the browser's default input. */ }
            invalid = true;
            event.preventDefault();
            event.stopImmediatePropagation();
        }, { capture: true, signal: guard.signal });
        // A controlled editor may consume beforeinput, render later and enable
        // its button on another tick. Require a stable target across two samples.
        async function readback() {
            delete window[key];
            try {
                for (let n = 0; n < 9; n++) {
                    if (!typed || invalid || !focused()) break;
                    const button = submit(form, hidden);
                    if (button && button === state.button && ready(state)) return keep(state);
                    state.button = value(input) === text && enabled(button) ? button : null;
                    await pause();
                }
                return stop('editor');
            } finally {
                guard.abort();
            }
        }
        Object.defineProperty(window, key, { value: readback, configurable: true });
        setTimeout(() => {
            guard.abort();
            if (window[key] === readback) delete window[key];
        }, 15000);
        return { status: 'ready' };
    }
    // Observe only new status messages after dispatch. Keep the most adverse
    // classification, never the message itself. A positive toast is not proof.
    function observeNotice() {
        const selector = '[role="alert"],[role="status"],[aria-live="assertive"],[data-e2e="toast"],[class*="toast" i],[class*="message-notice"]';
        const messages = () => all(document, selector).filter(el =>
            !el.closest(card + ',[contenteditable],.comment-input-inner-container,[data-e2e="comment-input"]'));
        const priority = ['none', 'accepted', 'review', 'rejected', 'restricted'];
        const classify = message => {
            if (/操作(?:过于|太)?频繁|安全验证|账号受限|禁止评论|评论已关闭|请先登录/.test(message)) return 'restricted';
            if (/(发布|发送|评论|回复)失败|无法(发布|发送|评论|回复)/.test(message)) return 'rejected';
            if (/审核中|正在审核|待审核|审核通过后/.test(message)) return 'review';
            if (/(发布|发送|评论|回复)成功|已(发布|发送|评论|回复)/.test(message)) return 'accepted';
            return 'none';
        };
        let ui = 'none';
        const previous = new WeakMap(messages().map(el => [el, classify(label(el))]));
        const observer = new MutationObserver(() => {
            for (const el of messages()) {
                const state = classify(label(el));
                if (previous.get(el) === state) continue;
                previous.set(el, state);
                if (priority.indexOf(state) > priority.indexOf(ui)) ui = state;
            }
        });
        observer.observe(document.body, { subtree: true, childList: true, characterData: true });
        setTimeout(() => observer.disconnect(), 60000);
        return () => ui;
    }
    // The host can perform a real browser click. Guard the exact control until
    // dispatch and expose only a read-only observation to subsequent calls.
    async function arm(state, prior) {
        const { button, input } = state;
        const selector = '[data-xunke-send="' + key + '"]';
        const visible = () => {
            const r = button.getBoundingClientRect();
            return !document.hidden && button.contains(document.elementFromPoint(r.x + r.width/2, r.y + r.height/2));
        };
        button.scrollIntoView({ block: 'center', behavior: 'instant' });
        // Scroll and sticky controls can settle on different animation frames.
        // Require two matching hit tests without reselecting a replaced button.
        let previous;
        for (let sample = 0; ; sample++) {
            if (!ready(state) || document.hidden || document.querySelector(selector)) return stop('editor');
            const r = button.getBoundingClientRect();
            const position = visible() && [r.x,r.y,r.width,r.height].join(',');
            if (position && position === previous) break;
            if (sample === 8) return stop('editor');
            previous = position;
            await pause();
        }
        const handler = new AbortController();
        const sequence = ['pointerdown','mousedown','pointerup','mouseup','click'];
        let step = 0, clickedAt = 0, changed = false;
        let notice = () => 'none';
        function capture(event) {
            let allowed = false;
            try {
                if (changed || event.type !== sequence[step] || !event.isTrusted || event.button !== 0 ||
                    !event.composedPath().includes(button) || button.dataset.xunkeSend !== key ||
                    document.querySelectorAll(selector).length !== 1 || !visible() || !ready(state)) return;
                if (event.type === 'click') {
                    prior.push(...rows().map(cid).filter(Boolean));
                    notice = observeNotice();
                    clickedAt = Date.now();
                    setTimeout(() => { delete window[key]; }, 60000);
                }
                step++;
                allowed = true;
            } finally {
                if (!allowed) {
                    changed = true;
                    event.preventDefault();
                    event.stopImmediatePropagation();
                }
            }
        }
        button.dataset.xunkeSend = key;
        for (const type of sequence) window.addEventListener(type, capture, { capture: true, signal: handler.signal });
        window[key] = () => ({
            trustedClick: !!clickedAt && !changed, clickedAt, prior: [...new Set(prior)], ui: notice(),
            // A rich editor can become readonly while the request is in flight.
            // Missing editor state never implies the draft was cleared.
            cleared: input.isConnected && value(input)?.trim() === '', restricted: !!restricted(),
        });
        setTimeout(() => {
            handler.abort();
            if (button.dataset.xunkeSend === key) delete button.dataset.xunkeSend;
            if (!clickedAt) delete window[key];
        }, 15000);
        return { status: 'ready' };
    }
    if (commit === 'arm' || commit === true) {
        const state = window[key];
        delete window[key];
        if (!state || !ready(state)) return stop('editor');
        const prior = rows().map(cid).filter(Boolean);
        if (commit === 'arm') return arm(state, prior);
        const clickedAt = Date.now();
        state.button.click();
        return { status: 'unknown', reason: 'unconfirmed', clickedAt, prior };
    }
    for (let i = 0; i < 18 && (!valid() || (!note && comment_id && !rows().length)); i++) {
        if (restricted()) return stop('restricted');
        await pause();
    }
    if (!valid()) return stop('target');
    if (note && !await openNotePanel()) return stop('editor');
    for (let i = 0; note && comment_id && !rows().length && i < 18; i++) await pause();
    if (!valid()) return stop('target');
    if (comment_id) {
        const failed = await reveal();
        if (failed) return failed;
    }
    if (ownText()) return stop('duplicate');
    const row = comment_id ? exactRow() : null;
    if (comment_id && !row) return stop('target');
    const index = row && rows().indexOf(row);
    if (forms().length > 1 || !forms().every(clean)) return stop('editor');
    if (row || !active(null)) {
        const control = row ? replyControl(row) : folded();
        if (!enabled(control) || !belongs(control) || !valid()) return stop('editor');
        control.click();
    }
    let current;
    for (let i = 0; i < 12; i++) {
        if (!valid() || (row && exactRow() !== row)) return stop('target');
        current = active(row);
        if (current && mode(current, row)) break;
        await pause();
    }
    if (!current || !mode(current, row) || attachment(current.form) || value(current.input).trim()) return stop('editor');
    const hidden = !arrows(current.form).length;
    const state = { ...current, row, index, hidden, initial: mode(current, row) };
    if (commit === 'input') return nativeInput(state);
    if (!enter(current.input)) return stop('editor');
    await pause();
    state.button = submit(current.form, hidden);
    if (!ready(state)) return stop('editor');
    return keep(state);
}

function unwrap(value) {
    return value?.session ? value.data : value;
}

export async function executeComment(page, args, reply) {
    const target = checkedTarget(page, args, reply);
    const key = randomUUID();
    const expression = commit => `(${compose})(${JSON.stringify(target)},${JSON.stringify(key)},${commit},${commentDOM})`;
    if (await page.senderId() !== target.sender) return [{ status: 'manual', reason: 'target' }];
    const readback = 'window["' + key + '"]()';
    const result = unwrap(page.insertOnce ? await page.insertOnce({
        prepare: expression("'input'"), readback,
    }) : await page.evaluateOnce(expression(false)));
    if (result?.status === 'manual') return [result];
    if (result?.status !== 'prepared') throw new CommandExecutionError('Unconfirmed editor preflight');
    if (await page.senderId() !== target.sender) return [{ status: 'manual', reason: 'target' }];
    const receipt = unwrap(typeof page.clickOnce === 'function' ? await page.clickOnce({
        prepare: expression("'arm'"),
        selector: '[data-xunke-send="' + key + '"]',
        readback,
    }) : await page.submitOnce(expression(true)));
    if (!['manual', 'unknown'].includes(receipt?.status)) throw new CommandExecutionError('Missing submission evidence');
    return [receipt];
}
