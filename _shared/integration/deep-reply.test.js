import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { executeComment } from '../comment-ui.js';

const chrome = process.env.CHROME_BIN || [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/chromium', '/usr/bin/google-chrome',
].find(existsSync);
const work = '7000000000000000001';
const job = {
    video: work, work_id: work, text: '测试',
    sender: 'MS4wLjABAAAAfictional01', uid: 'MS4wLjABAAAAfictional02',
    parent_id: '7000000000000000011', comment_id: '7100000000000000012', original: '同文[微笑]',
};

async function scripts(layout) {
    const target = { ...job, url: 'https://www.douyin.com/' + layout + '/' + work };
    let prepare, commit;
    await executeComment({
        senderId: async () => job.sender,
        evaluateOnce: async code => { prepare = code; return {status:'prepared'}; },
        submitOnce: async code => { commit = code; return {status:'unknown'}; },
    }, target, true);
    return {target, prepare, commit};
}

// Only the last root page and the second expansion contain the requested child.
// Never connect this fixture to a live browser session.
async function page({target, prepare, commit}, mode) {
    const {sender, uid, comment_id, parent_id} = target;
    const base = 'https://www.douyin.com/user/';
    document.body.innerHTML = '<nav><a href="' + base + sender + '">我</a></nav>' +
        '<div data-e2e="comment-list"></div><div data-e2e="comment-input"><textarea></textarea>' +
        '<button data-e2e="comment-send">发送</button></div>';
    const editor = document.querySelector('[data-e2e="comment-input"]');
    const input = editor.querySelector('textarea');
    const list = document.querySelector('[data-e2e="comment-list"]');
    let sent=0, expanded=0, scrolled=0, chosen=[], wrong=0;
    editor.querySelector('button').onclick = () => sent++;
    const add = (node, id, child=false) => {
        const row = document.createElement('div');
        row.dataset.e2e = child?'comment-level-2':'comment-item';
        row.dataset.cid = id;
        row.innerHTML = '<a href="' + base + uid + '">同名</a>' +
            '<p data-e2e="comment-content">同文<img alt="[微笑]"></p><button>回复</button>';
        row.querySelector('button').onclick = () => {
            chosen.push(row.dataset.cid);
            editor.dataset.replyTo = row.dataset.cid;
            if (mode.startsWith('author-')) input.placeholder='回复@同名作者：';
        };
        node.append(row);
        return row;
    };
    const decoy = node => {
        const button = document.createElement('button');
        button.innerText = '展开2条回复';
        button.onclick = () => wrong++;
        node.append(button);
    };
    function mount() {
        const root=add(list,parent_id);
        if (mode==='ambiguous-root') add(list,parent_id);
        if (mode==='other-work') root.dataset.awemeId='7000000000000000099';
        const control=document.createElement('button');
        const label=document.createElement('span');
        control.append(label);
        root.append(control);
        label.innerText='展开2条回复';
        decoy(root.querySelector('p'));
        if (mode==='ambiguous-control') decoy(root);
        control.onclick=()=>{
            if (++expanded===1) {
                if (mode==='stalled') return;
                add(root,'7123456789000000011',true);
                label.innerText='展开更多';
                const close=document.createElement('button');
                close.innerText='收起';
                close.onclick=()=>wrong++;
                root.append(close);
                if (mode==='draft') input.value='已有草稿';
                if (mode==='switch') document.querySelector('nav a').href=base+uid;
                return;
            }
            const child=add(root,comment_id,true);
            if (mode.startsWith('author-')) {
                const user=child.querySelector('a');
                user.innerHTML='<span>同名作者</span><div>作者</div>';
                if (mode==='author-nested') user.innerHTML='<span><span>同名作者</span></span><div><div>作者</div></div>';
                if (mode==='author-plain') user.textContent='同名作者';
                if (mode==='author-other') user.lastElementChild.textContent='其他';
                if (mode==='author-extra') user.append('另一个昵称');
            }
            if (mode==='cross') child.dataset.rootId='7123456789000000044';
            if (mode==='duplicate') add(root,comment_id,true);
            if (mode==='conflict') child.querySelector('a').href=base+sender;
            control.remove();
        };
    }
    function step() {
        const row=add(list,'763000000000000000'+scrolled);
        decoy(row);
        row.scrollIntoView=()=>{ if (++scrolled<7) step(); else mount(); };
    }
    step();
    const run=code=>Function('location','return '+code)(new URL(target.url));
    const draft=await run(prepare);
    if (draft.status==='prepared') {
        if (mode==='lost') document.querySelector('[data-cid="'+comment_id+'"]').remove();
        await run(commit);
    }
    return {sent, expanded, scrolled, chosen, wrong};
}

test('reveal only the bound root and child before the single submission', {skip:!chrome}, async t => {
    const modes=['ok','author-badge','author-nested','author-other','author-plain','author-extra','ambiguous-root','ambiguous-control','other-work','stalled','draft','switch','cross','duplicate','conflict','lost'];
    const cases=[];
    for (const layout of ['video','note']) cases.push(await scripts(layout));
    const profile=mkdtempSync(join(tmpdir(),'deep-reply-'));
    try {
        const file=join(profile,'fixture.html');
        writeFileSync(file,'<!doctype html><meta charset="utf-8"><body><script>' +
            '(async()=>{const results=[];for (const item of '+JSON.stringify(cases).replaceAll('<','\\u003c')+
            ') for (const mode of '+JSON.stringify(modes)+') results.push(await ('+page+')(item, mode));'+
            'document.body.textContent=JSON.stringify(results);})().catch(e=>document.body.textContent=e.message)</script>');
        const html = execFileSync(chrome, ['--headless=new', '--disable-background-networking',
            '--host-resolver-rules=MAP * ~NOTFOUND', '--no-first-run', '--disable-sync','--disable-extensions',
            '--user-data-dir='+join(profile,'profile'),'--virtual-time-budget=400000','--dump-dom',pathToFileURL(file).href],
        {encoding:'utf8', timeout:20000, stdio:['ignore','pipe','pipe']});
        const results=JSON.parse(html.match(/<body>(.*?)<\/body>/s)[1]);
        for (const layout of ['video','note']) for (const mode of modes) {
            const actual=results.shift();
            await t.test(layout+' '+mode,()=>{
                const expanded=['ambiguous-root','ambiguous-control','other-work'].includes(mode) ? 0 :
                    ['stalled','draft','switch'].includes(mode) ? 1 : 2;
                const chosen=(mode.startsWith('author-')||['ok','lost'].includes(mode))?[job.comment_id]:[];
                assert.deepEqual(actual,{sent:Number(['ok','author-badge','author-nested','author-plain'].includes(mode)),expanded,scrolled:7,chosen,wrong:0});
            });
        }
    } finally {
        rmSync(profile,{recursive:true,force:true});
    }
});
