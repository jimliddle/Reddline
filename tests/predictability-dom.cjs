// Exercises the actual app script and DOM with jsdom and fake-indexeddb.
// No network requests, API credentials, or real provider charges.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');
const { indexedDB } = require('fake-indexeddb');
const html = fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
const words = (n,prefix) => Array.from({length:n},(_,i) => `${prefix}${i}`).join(' ');
const prefix = words(200,'context');
const continuation = 'The harbour reopened after the final inspection yesterday. '+words(192,'detail');
const source = prefix+' '+continuation;
const requests = [];
let mode = 'ok', exported;
const dom = new JSDOM(html,{url:'https://reddline.test',runScripts:'outside-only',pretendToBeVisual:true});
const w = dom.window, $ = id => w.document.getElementById(id);
w.indexedDB = indexedDB; w.structuredClone = structuredClone;
Object.defineProperty(w,'crypto',{value:require('node:crypto').webcrypto});
Object.defineProperty(w.HTMLElement.prototype,'innerText',{get(){return this.textContent;},set(value){this.textContent=value;}});
w.HTMLElement.prototype.scrollIntoView = function(){};
w.matchMedia = () => ({matches:false});
w.fetch = async(url,options) => {
  const body = JSON.parse(options.body);
  requests.push({url,body,headers:options.headers});
  if (mode === 'hold') return new Promise((resolve,reject) => {
    options.signal.addEventListener('abort',() => reject(new w.DOMException('Aborted','AbortError')),{once:true});
  });
  if (mode === 'error') return new Response('{}',{status:429});
  const text = mode === 'short' ? 'No.' : continuation;
  const model = mode === 'alias' ? 'claude-fable-5-1' : body.model || 'gemini-test-returned';
  let data;
  if (url.includes('anthropic')) data = {model,stop_reason:'end_turn',content:[{type:'text',text}],usage:{output_tokens:100}};
  else if (url.includes('openai')) data = {model,choices:[{finish_reason:mode === 'truncated' ? 'length' : 'stop',message:{content:text}}],usage:{completion_tokens:100}};
  else data = {modelVersion:model,candidates:[{finishReason:'STOP',content:{parts:[{thought:true,text:'PRIVATE REASONING'},{text}]}}],usageMetadata:{candidatesTokenCount:100}};
  return new Response(JSON.stringify(data),{status:200});
};
let app;
const waitFor = async(fn) => {
  const deadline=Date.now()+5000;
  while (!fn()) {
    if (Date.now()>deadline) throw new Error('Timed out waiting for test state');
    await new Promise(resolve => setTimeout(resolve,5));
  }
};
async function main(){
  try {
    w.eval(script.replace('  renderChatLog();\n})();','  renderChatLog(); window.__booted = true;\n})();')+
      '\nwindow.__app={state,Store,setText,setMode,openPredictability,startPredictability,closePredictability,updatePredictSetup,backupPayload,normaliseBackup,callLLM,validRewriteSelection,flushDocsPersist,get result(){return predictResult},get job(){return predictJob}};');
    app = w.__app;
    await waitFor(() => w.__booted);
    await app.Store.setKeys({openai:'test-openai-key',anthropic:'test-claude-key',gemini:'test-gemini-key'});
    app.state.provider='anthropic'; app.state.model='writing-model';
    app.setText(source,false,false);
    const open = (provider='openai',model='gpt-5.6-sol') => {
      app.openPredictability(); $('predictProvider').value=provider; $('predictProvider').onchange();
      $('predictModel').value=model; $('predictScope').value='document'; app.updatePredictSetup();
    };
    open();
    assert.match($('predictBudget').textContent,/5 API requests/);
    await app.startPredictability();
    assert.equal(app.result.state,'Complete');
    assert.equal(requests.length,5);
    assert.ok($('predictResults').querySelector('mark'));
    assert.match($('predictResults').textContent,/appeared in 5 of 5/);
    for (const {body,headers} of requests) {
      assert.equal(body.model,'gpt-5.6-sol');
      assert.equal(headers.Authorization,'Bearer test-openai-key');
      assert.equal(body.messages.length,2);
      assert.equal(JSON.parse(body.messages[1].content).precedingText,prefix+' ');
      assert.ok(!JSON.stringify(body).includes('detail100'));
      assert.equal(body.temperature,1);
      assert.equal(body.max_completion_tokens,1024);
    }
    assert.equal(app.state.provider,'anthropic'); assert.equal(app.state.model,'writing-model');
    assert.equal(app.state.text,source);
    const backup = app.backupPayload();
    assert.equal(backup.settings.predictability.provider,'openai');
    assert.equal(app.normaliseBackup(backup).settings.predictability.model,'gpt-5.6-sol');
    assert.ok(!JSON.stringify(backup).includes('test-openai-key'));
    w.Blob = Blob;
    w.download = (blob,name) => {exported={blob,name};};
    $('predictExport').onclick();
    const report = JSON.parse(await exported.blob.text());
    assert.equal(report.passages[0].sampleCount,5);
    assert.equal(report.passages[0].samples[0].usage.completion_tokens,100);
    assert.ok(!Object.hasOwn(report,'source'));
    assert.ok(!JSON.stringify(report).includes('test-openai-key'));
    console.log('PASS: request isolation, held-out continuation, sample counts, report and backup');

    $('predictResults').querySelector('button').click();
    assert.equal($('rewriteScopeSelection').checked,true);
    assert.equal(app.validRewriteSelection().start,source.indexOf('The harbour'));
    assert.equal(app.validRewriteSelection().text,continuation);
    assert.ok($('rewriteBack').classList.contains('show'));
    assert.equal(app.state.text,source);
    $('rewriteCancel').onclick();
    console.log('PASS: exact passage handed to the existing rewrite review');

    for (const [provider,model] of [['anthropic','claude-test'],['gemini','gemini-3.6-flash']]) {
      open(provider,model); await app.startPredictability();
      assert.equal(app.result.state,'Complete');
      assert.ok(!$('predictResults').textContent.includes('PRIVATE REASONING'));
      assert.equal(app.result.passages[0].samples.length,5);
      app.closePredictability();
    }
    console.log('PASS: Anthropic and Gemini adapters, including Gemini thought exclusion');

    open('anthropic','claude-fable-5-1');
    assert.equal($('predictStart').disabled,true);
    const blocked=requests.length;
    await app.startPredictability();
    assert.equal(requests.length,blocked);
    $('predictModel').value='claude-unknown-alias'; app.updatePredictSetup();
    mode='alias'; await app.startPredictability();
    assert.equal(requests.length,blocked+1);
    assert.match($('predictStatus').textContent,/confirmed API text watermarking/);
    assert.equal(app.result.passages[0].samples.length,0);
    app.closePredictability();
    console.log('PASS: known watermark exclusions and provider-resolved aliases');

    for (const failure of ['error','truncated','short']) {
      mode=failure; open(); const before=requests.length;
      await app.startPredictability();
      assert.equal(requests.length,before+1);
      assert.equal(app.result.state,'Stopped early');
      assert.equal(app.result.passages[0].samples.length,0);
      assert.ok(!$('predictResults').textContent.includes('Weighted overlap index: 0'));
      app.closePredictability();
    }
    console.log('PASS: failed requests stop without retries or false zero scores');

    mode='hold'; open(); let before=requests.length;
    const cancelled = app.startPredictability(); await waitFor(() => requests.length>before);
    $('predictCancel').onclick(); await cancelled;
    assert.equal(requests.length,before+1); assert.equal(app.result.state,'Cancelled');
    app.closePredictability();
    open(); before=requests.length;
    const edited = app.startPredictability(); await waitFor(() => requests.length>before);
    app.setText(source+' Updated.'); await edited;
    assert.equal(requests.length,before+1); assert.equal(app.result.stale,true);
    assert.match($('predictResults').textContent,/Out of date/);
    app.closePredictability();
    console.log('PASS: cancellation and edits abort in-flight requests');

    mode='ok'; app.setText(source); open(); await app.startPredictability();
    app.setText(source+' New text.');
    assert.equal($('predictResults').querySelector('button').disabled,true);
    app.closePredictability(); app.setMode('rules');
    assert.equal($('predictLaunch').hidden,true);
    before=requests.length; await app.startPredictability(); assert.equal(requests.length,before);
    app.setMode('ai'); open(); $('predictSampling').value='default'; app.updatePredictSetup();
    await app.startPredictability(); assert.ok(!Object.hasOwn(requests.at(-1).body,'temperature'));
    app.closePredictability();
    assert.equal(typeof await app.callLLM([{role:'user',content:'test'}],'test'), 'string');
    console.log('PASS: stale rewrite protection, Rules only, explicit default sampling and existing string API');
  } finally {if (app) await app.flushDocsPersist(); await new Promise(resolve => setTimeout(resolve,200)); w.close();}
}
main().catch(error => {console.error(error);process.exitCode=1;});
