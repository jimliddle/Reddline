// Real browser integration with mocked providers; never sends text or keys externally.
// Requires Playwright and an installed Chromium. Optional CHROMIUM_EXECUTABLE overrides the binary.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { chromium } = require('playwright');
const root = path.join(__dirname,'..');
const source = Array.from({length:200},(_,i) => `context${i}`).join(' ') + ' ' +
  'The harbour reopened after the final inspection yesterday. ' + Array.from({length:192},(_,i) => `detail${i}`).join(' ');
const continuation = source.split(' ').slice(200).join(' ');
const requests = [], errors = [];
let responseMode = 'ok', pending = null;
const server = http.createServer((req,res) => {
  res.setHeader('Content-Type','text/html; charset=utf-8');
  res.end(fs.readFileSync(path.join(root,'index.html')));
});
const apiURL = /https:\/\/(api\.openai\.com|api\.anthropic\.com|generativelanguage\.googleapis\.com)\//;
async function main(){
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  let browser;
  try {
    browser = await chromium.launch({ headless:true,
      ...(process.env.CHROMIUM_EXECUTABLE ? {executablePath:process.env.CHROMIUM_EXECUTABLE} : {}),
      args:['--no-sandbox','--disable-dev-shm-usage'] });
    const context = await browser.newContext({viewport:{width:1280,height:900}});
    await context.route('**/*',async route => {
      const url = route.request().url();
      if (url.startsWith('http://127.0.0.1:')) return route.continue();
      if (!apiURL.test(url)) return route.abort();
      const body = route.request().postDataJSON();
      requests.push({url,body,headers:route.request().headers()});
      if (responseMode === 'hold') {
        pending = route;
        return;
      }
      if (responseMode === 'error') return route.fulfill({status:429,contentType:'application/json',body:'{}'});
      const model = responseMode === 'watermark-alias' ? 'claude-fable-5-1' : body.model || 'gemini-test-returned';
      const text = responseMode === 'short' ? 'No.' : continuation;
      let data;
      if (url.includes('anthropic')) data = {model,stop_reason:'end_turn',content:[{type:'text',text}],usage:{input_tokens:100,output_tokens:100}};
      else if (url.includes('openai')) data = {model,choices:[{finish_reason:responseMode === 'truncated' ? 'length' : 'stop',message:{content:text}}],usage:{prompt_tokens:100,completion_tokens:100}};
      else data = {modelVersion:model,candidates:[{finishReason:'STOP',content:{parts:[{thought:true,text:'PRIVATE REASONING MUST NOT BE SCORED'},{text}]}}],usageMetadata:{promptTokenCount:100,candidatesTokenCount:100}};
      return route.fulfill({contentType:'application/json',body:JSON.stringify(data)});
    });
    const page = await context.newPage();
    page.on('pageerror',e => errors.push(e.message));
    await page.goto(`http://127.0.0.1:${server.address().port}`,{waitUntil:'domcontentloaded'});
    await page.waitForFunction(() => typeof Store !== 'undefined' && Store.status().idbOK && typeof predictPreferences !== 'undefined');
    await page.evaluate(async text => {
      await Store.setKeys({openai:'test-openai-key',anthropic:'test-claude-key',gemini:'test-gemini-key'});
      state.provider = 'anthropic'; state.model = 'writer-model';
      setText(text,false,false);
    },source);
    const open = async(provider='openai',model='gpt-5.6-sol') => {
      await page.locator('#btnPredict').click();
      await page.locator('#predictProvider').selectOption(provider);
      await page.locator('#predictModel').fill(model);
      await page.locator('#predictScope').selectOption('document');
    };
    const run = async() => {
      await page.locator('#predictStart').click();
      await page.waitForFunction(() => predictResult && !predictJob);
    };

    await open();
    assert.match(await page.locator('#predictBudget').innerText(),/5 API requests/);
    assert.match(await page.locator('#predictWatermark').innerText(),/not been verified/);
    await run();
    assert.equal(requests.length,5);
    assert.ok(await page.locator('#predictResults mark').count());
    assert.match(await page.locator('#predictResults').innerText(),/appeared in 5 of 5/);
    for (const {body,headers} of requests) {
      assert.equal(body.model,'gpt-5.6-sol');
      assert.equal(headers.authorization,'Bearer test-openai-key');
      assert.equal(body.messages.length,2);
      assert.ok(!JSON.stringify(body).includes('detail100'));
      assert.ok(!JSON.stringify(body).includes('voice'));
      assert.equal(body.temperature,1);
      assert.equal(body.max_completion_tokens,1024);
    }
    assert.deepEqual(await page.evaluate(() => [state.provider,state.model,state.text]),['anthropic','writer-model',source]);
    const backup = await page.evaluate(() => backupPayload());
    assert.equal(backup.settings.predictability.provider,'openai');
    assert.ok(!JSON.stringify(backup).includes('test-openai-key'));
    const downloadPromise = page.waitForEvent('download');
    await page.locator('#predictExport').click();
    const downloaded = await downloadPromise;
    const report = JSON.parse(fs.readFileSync(await downloaded.path(),'utf8'));
    assert.equal(report.passages[0].sampleCount,5);
    assert.equal(report.passages[0].samples[0].usage.completion_tokens,100);
    assert.ok(!Object.hasOwn(report,'source'));
    assert.ok(!JSON.stringify(report).includes('test-openai-key'));
    console.log('PASS: provider isolation, withheld text, request budget, evidence, report and backup');

    await page.getByRole('button',{name:'Review a rewrite of this passage'}).click();
    assert.equal(await page.locator('#rewriteScopeSelection').isChecked(),true);
    assert.equal(await page.locator('#rewriteBack').isVisible(),true);
    assert.deepEqual(await page.evaluate(() => [validRewriteSelection().start,validRewriteSelection().text]),[source.indexOf('The harbour'),continuation]);
    await page.locator('#rewriteCancel').click();
    assert.equal(await page.evaluate(() => state.text),source);
    console.log('PASS: analysis hands off an exact selection to the existing review workflow');

    for (const [provider,model] of [['anthropic','claude-test'],['gemini','gemini-3.6-flash']]) {
      await open(provider,model); await run();
      assert.equal(await page.evaluate(() => predictResult.state),'Complete');
      assert.ok(!(await page.locator('#predictResults').innerText()).includes('PRIVATE REASONING'));
      await page.locator('#predictClose').click();
    }
    console.log('PASS: Claude and Gemini request/response adapters');

    await open('anthropic','claude-fable-5-1');
    assert.equal(await page.locator('#predictStart').isDisabled(),true);
    assert.match(await page.locator('#predictBudget').innerText(),/excluded/);
    await page.locator('#predictModel').fill('claude-unknown-alias');
    responseMode = 'watermark-alias';
    const aliasBefore = requests.length;
    await run();
    assert.equal(requests.length-aliasBefore,1);
    assert.match(await page.locator('#predictStatus').innerText(),/confirmed API text watermarking/);
    assert.equal(await page.evaluate(() => predictResult.passages[0].samples.length),0);
    await page.locator('#predictClose').click();
    console.log('PASS: confirmed watermark exclusion, including resolved aliases');

    for (const mode of ['error','truncated','short']) {
      responseMode = mode;
      await open();
      const before = requests.length;
      await run();
      assert.equal(requests.length-before,1);
      assert.equal(await page.evaluate(() => predictResult.passages[0].samples.length),0);
      assert.equal(await page.evaluate(() => predictResult.state),'Stopped early');
      await page.locator('#predictClose').click();
    }
    console.log('PASS: rate limits and unusable responses stop without retries or false zero scores');

    responseMode = 'hold';
    await open();
    const beforeCancel = requests.length;
    await page.locator('#predictStart').click();
    await page.waitForFunction(() => predictJob && predictResult.attemptedRequests === 1);
    await page.locator('#predictCancel').click();
    await page.waitForFunction(() => !predictJob);
    if (pending) { await pending.abort().catch(()=>{}); pending = null; }
    assert.equal(requests.length-beforeCancel,1);
    assert.equal(await page.evaluate(() => predictResult.state),'Cancelled');
    await page.locator('#predictClose').click();
    console.log('PASS: cancellation stops further provider requests');

    responseMode = 'ok';
    await open(); await run();
    await page.evaluate(() => setText(state.text+' Changed.'));
    assert.match(await page.locator('#predictResults').innerText(),/Out of date/);
    assert.equal(await page.getByRole('button',{name:'Review a rewrite of this passage'}).isDisabled(),true);
    await page.locator('#predictClose').click();
    await page.locator('#modeRules').click();
    assert.equal(await page.locator('#btnPredict').isVisible(),false);
    await page.evaluate(() => startPredictability());
    assert.equal(await page.evaluate(() => predictJob),null);
    console.log('PASS: stale results and Rules only mode');

    await page.locator('#modeAI').click();
    await open();
    await page.setViewportSize({width:390,height:844});
    const layout = await page.locator('#predictBack .modal').evaluate(el => ({scroll:el.scrollWidth,width:el.clientWidth,left:el.getBoundingClientRect().left,right:el.getBoundingClientRect().right}));
    assert.ok(layout.scroll <= layout.width+1);
    assert.ok(layout.left >= 0 && layout.right <= 391);
    if (process.env.PREDICT_SCREENSHOT) await page.screenshot({path:process.env.PREDICT_SCREENSHOT});
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('#predictBack').isVisible(),false);
    assert.deepEqual(errors,[]);
    console.log('PASS: mobile dialog fits, Escape closes, no JavaScript errors');
  } finally {
    if (browser) await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
