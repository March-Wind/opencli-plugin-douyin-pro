import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {getRegistry} from '@jackwener/opencli/registry';
import '../comments.js';
import '../comment-replies.js';
import '../comment-post.js';
import '../comment-reply.js';

const video='7200000000000000000';
const ids=['7100000000000000001','7100000000000000002'];
const command=name=>getRegistry().get('douyin/'+name);
function pageFor(replies) {
    const cursors=[];
    const fetch=async url=>{
        cursors.push(new URL(url).searchParams.get('cursor'));
        return new Response(replies.shift());
    };
    return {
        cursors,
        async goto(url){assert.equal(url,'https://creator.douyin.com/')},
        evaluate:code=>vm.runInNewContext(code,{setTimeout,clearTimeout,AbortController,fetch}),
    };
}
for (const [key,enc] of [['L1',JSON.stringify],['L2',String]]) {
    test(key+' adjacent decimal identifiers remain distinct',async()=>{
        const rows=ids.map(id=>`{"cid":${enc(id)},"user":{"uid":${enc(id)}},"text":"${id}"}`);
        const page=pageFor([`{"comments":[${rows}]}`]);
        const result=await command('comments').func(page,{video});
        assert.deepEqual(result.map(r=>r.cid),ids);
        assert.deepEqual(result.map(r=>r.uid),ids);
        assert.deepEqual(result.map(r=>r.text),ids);
    });
}
test('large and leading-zero cursors survive pagination, cycles stop', async()=>{
    const page=pageFor([
        `{"comments":[],"has_more":1,"cursor":${ids[0]}}`,
        '{"comments":[{"cid":"01234567890"}],"has_more":1,"cursor":"0009"}',
        `{"comments":[],"has_more":1,"cursor":${ids[0]}}`,
    ]);
    const data=await command('comments').func(page,{video});
    assert.equal(data[0].cid,'01234567890');
    assert.deepEqual(page.cursors,['0',ids[0],'0009']);
});
test('reject an invalid response without echoing content', async()=>{
    const page=pageFor(['{"comments":"PRIVATE"']);
    await assert.rejects(command('comments').func(page,{video}),
        err=>err.code==='COMMAND_EXEC'&&!String(err.message).includes('PRIVATE'));
});
test('work conflicts do not enter comment results',async()=>{
    const page=pageFor([`{"comments":[{"cid":"${ids[0]}","aweme_id":"${ids[1]}"}]}`]);
    await assert.rejects(command('comments').func(page,{video}),err=>err.code==='COMMAND_EXEC');
});
test('ordinary command invocations cannot submit or navigate',async()=>{
    for (const op of ['comment-post','comment-reply']){
        let calls=0;
        const page={goto(){calls++;},evaluate(){calls++;return true;}};
        const cmd=command(op);
        assert.equal(cmd.navigateBefore,false);
        await assert.rejects(cmd.func(page,{video,text:'not sent',nickname:'same',snippet:'x'}),err=>err.code==='ARGUMENT');
        assert.equal(calls,0);
    }
});

const readReplies=(page,limit=2)=>command('comment-replies').func(page,{video,limit,'comment-id':ids[0]});
const child='7100000000000000003';
const rootPage=(rows,count=rows.length)=>pageFor([JSON.stringify({
    comments:[{cid:ids[0],reply_comment_total:count,reply_comment:rows}],
})]);
test('embedded replies preserve root and direct target separately',async()=>{
    const page=rootPage([{cid:ids[1],reply_id:ids[0]},{cid:child,reply_id:ids[0],reply_to_reply_id:ids[1]}]);
    const rows=await readReplies(page);
    assert.deepEqual(rows.map(r=>[r.cid,r.root_id,r.reply_to_reply_id]),[
        [ids[1],ids[0],''],[child,ids[0],ids[1]]]);
});
test('reject cross-work, cross-thread and duplicate conflicting fields',async()=>{
    for (const rows of [
        [{cid:child,aweme_id:ids[1]}],
        [{cid:child,root_id:ids[1]}],
        [{cid:ids[0]}],
        [{cid:child,text:'A'},{cid:child,text:'B'}],
    ]) await assert.rejects(readReplies(rootPage(rows)),err=>err.code==='COMMAND_EXEC');
});
test('zero reply count can end collection without opening a work', async()=>{
    assert.deepEqual(await readReplies(rootPage([])),[]);
});
test('retains distinct same-text replies and incomplete nested evidence',async()=>{
    const rows=await readReplies(rootPage([{cid:ids[1],text:'same'},{cid:child,text:'same'}]));
    assert.deepEqual(rows.map(r=>r.cid),[ids[1],child]);
    assert.equal(rows[0].reply_to_reply_id,'');
    assert.equal(rows[0].reply_id,'');
});

test('foreign URLs, conflicting query targets and rounded IDs stop before navigation', async()=>{
    for (const key of ['https://notdouyin.com/video/'+video,'https://www.douyin.com/video/'+video+'?modal_id='+ids[0],Number(video)]) {
        let visited=false;
        const page={goto:async()=>{visited=true;}};
        await assert.rejects(command('comments').func(page,{video:key}),e=>e.code==='ARGUMENT');
        assert.equal(visited,false);
    }
});

test('a wrong sender cannot trigger input or submission', async()=>{
    const page={ senderId: async()=> 'MS4wLjABAAAAfictional01', evaluateOnce:assert.fail, submitOnce:assert.fail };
    const [result]=await command('comment-post').func(page,{
        video,work_id:video,url:'https://www.douyin.com/video/'+video,sender:'MS4wLjABAAAAfictional02',text:'test',
    });
    assert.equal(result.status,'manual');
});

test('a card may expose its exact comment ID in its own tooltip, never a child card',async()=>{
    const {commentDOM}=await import('./comment-dom.js');
    const card={dataset:{},querySelectorAll:()=>[tip,nested]};
    const tip={id:'tooltip_'+ids[0],closest:()=>card};
    const nested={id:'tooltip_'+ids[1],closest:()=>({})};
    const {cid}=commentDOM(video);
    assert.equal(cid(card),ids[0]);
    card.dataset.cid=ids[1];
    assert.equal(cid(card),'');
    delete card.dataset.cid;
    tip.id='tooltip_'+ids[0]+'_suffix';
    assert.equal(cid(card),'');
});

test('a host offering a native click gets exactly one bound plan without a fallback',async()=>{
    const sender='MS4wLjABAAAAfictional01';
    let clicks=0;
    const page={
        senderId:async()=>sender,
        evaluateOnce:async()=>({status:'prepared'}),
        submitOnce:assert.fail,
        async clickOnce({prepare,selector,readback}){
            clicks++;
            const [,key]=selector.match(/^\[data-xunke-send="([a-f0-9-]{36})"\]$/);
            assert.ok(prepare.includes(key));
            assert.equal(readback,'window["'+key+'"]()');
            return {status:'manual',reason:'editor'};
        },
    };
    const [result]=await command('comment-post').func(page,{
        video,work_id:video,url:'https://www.douyin.com/video/'+video,text:'test',sender,
    });
    assert.equal(clicks,1);
    assert.equal(result.status,'manual');
});

test('the host owns single-line input and click with no synthetic fallback', async()=>{
    const sender='MS4wLjABAAAAfictional01';
    const params={video,work_id:video,url:'https://www.douyin.com/video/'+video,text:'示例',sender};
    const post=command('comment-post').func;
    const calls=[];
    const page={
        senderId:async()=>sender,
        evaluateOnce:assert.fail,
        submitOnce:assert.fail,
        async insertOnce({prepare,readback}){
            assert.equal(typeof prepare,'string');
            assert.equal(typeof readback,'string');
            calls.push('input');
            return {status:'prepared'};
        },
        async clickOnce(){
            calls.push('click');
            return {status:'unknown'};
        },
    };
    await post(page,params);
    assert.deepEqual(calls,['input','click']);
    const stopped=await post({...page,insertOnce:async()=>({status:'manual',reason:'editor'})},params);
    assert.equal(stopped[0].status,'manual');
    await assert.rejects(post({...page,insertOnce:async()=>{throw Error('stopped')}},params),/stopped/);
    await assert.rejects(post({...page,clickOnce:undefined},params),e=>e.code==='ARGUMENT');
    for (const sep of ['\n','\u2028','\u2029','\u0085'])
        await assert.rejects(post(page,{...params,text:'a'+sep+'b'}),e=>e.code==='ARGUMENT');
    assert.deepEqual(calls,['input','click']);
});
