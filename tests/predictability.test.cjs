const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');
const html = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
const core = html.split('/* ---------- predictability core (also exercised by the Node tests) ---------- */')[1]
  .split('/* ---------- end predictability core ---------- */')[0];
const api = vm.runInNewContext(core + '\n({predictTokens,predictPassages,predictPrompt,predictOverlap,predictUsableText,predictWatermarkStatus,normalisePredictPreferences})');
const words = (n, prefix='word') => Array.from({length:n}, (_,i) => `${prefix}${i}`).join(' ');

test('inline executable script parses and is authorised by the actual CSP', () => {
  const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
  new vm.Script(script);
  const hash = crypto.createHash('sha256').update(script).digest('base64');
  assert.ok(html.includes(`'sha256-${hash}'`));
  assert.ok(!/script-src[^;]*'unsafe-inline'/.test(html));
});
test('passages stay bounded, non-overlapping and within the requested selection', () => {
  for (const n of [160,200,399,400,600,2000]) {
    const text = words(n);
    const passages = api.predictPassages(text,3,71);
    assert.ok(passages.length <= 3);
    let previousEnd = 71;
    for (const p of passages) {
      assert.ok(p.prefixWords >= 80 && p.targetWords >= 80);
      assert.ok(p.prefixWords + p.targetWords <= 400);
      assert.ok(p.start >= previousEnd);
      assert.equal(p.prefix,text.slice(p.start-71,p.split-71));
      assert.equal(p.original,text.slice(p.split-71,p.end-71));
      previousEnd = p.end;
    }
  }
  assert.throws(() => api.predictPassages(words(159)), /at least 160/);
});
test('the request cannot leak the withheld continuation or append other attempts', () => {
  const p = api.predictPassages(words(200,'lead')+' '+words(200,'withheld'))[0];
  const prompt = api.predictPrompt(p);
  assert.equal(prompt.messages.length,1);
  assert.equal(JSON.parse(prompt.messages[0].content).precedingText,p.prefix);
  assert.ok(!JSON.stringify(prompt).includes('withheld'));
  assert.equal(JSON.stringify(api.predictPrompt(p)),JSON.stringify(prompt));
});
test('a hand-computed four-word match has the expected BScore', () => {
  const r = api.predictOverlap('one two three four',['one two three four']);
  assert.ok(Math.abs(r.score-Math.log(4)) < 1e-12);
  assert.equal(r.evidence.length,1);
  assert.equal(r.evidence[0].count,1);
  assert.equal(api.predictOverlap('one two three four',['five six seven eight']).score,0);
  assert.equal(api.predictOverlap('one two three four',[]).score,null);
});
test('counts are per sample, not per phrase occurrence; sample order does not matter', () => {
  const samples = ['one two three four one two three four','one two three four','five six seven eight'];
  const r = api.predictOverlap('one two three four',samples);
  assert.equal(r.evidence[0].count,2);
  assert.equal(r.sampleCount,3);
  assert.ok(Math.abs(r.score-api.predictOverlap('one two three four',samples.reverse()).score) < 1e-12);
});
test('normalisation preserves exact original offsets for highlights', () => {
  const original = 'Intro. Café, DON’T—forget these words!';
  const r = api.predictOverlap(original,["café don't forget these words"]);
  assert.equal(r.evidence.length,1);
  assert.equal(original.slice(r.evidence[0].start,r.evidence[0].end),'Café, DON’T—forget these words');
});
test('duplicate samples are reported and overlapping highlight spans do not overlap', () => {
  const original = words(80);
  const r = api.predictOverlap(original,[original,original]);
  assert.equal(r.distinctSamples,1);
  assert.ok(r.evidence.length);
  r.evidence.forEach((m,i) => {
    assert.equal(m.count,2);
    if (i) assert.ok(r.evidence[i-1].end <= m.start);
  });
});
test('short responses and prefix echoes are rejected; excessive length is capped', () => {
  const p = api.predictPassages(words(400))[0];
  assert.throws(() => api.predictUsableText(p,'I cannot continue this.'),/too little/);
  assert.throws(() => api.predictUsableText(p,p.prefix+' '+words(200,'extra')),/repeated/);
  assert.equal(api.predictTokens(api.predictUsableText(p,words(500,'other'))).length,p.targetWords);
});
test('watermark policy uses documented models and never invents a watermark-free provider', () => {
  assert.equal(api.predictWatermarkStatus('anthropic','claude-fable-5-1').status,'confirmed');
  assert.equal(api.predictWatermarkStatus('anthropic','claude-mythos-5-1-20260901').status,'confirmed');
  for (const [provider,model] of [['anthropic','claude-sonnet-5'],['anthropic','claude-future-9'],['gemini','gemini-3.6-flash'],['openai','gpt-5.6-sol']]) {
    assert.equal(api.predictWatermarkStatus(provider,model).status,'unknown');
  }
});
test('untrusted preferences cannot create arbitrary providers or unbounded request counts', () => {
  const p = api.normalisePredictPreferences({provider:'https://attacker.invalid',samples:999999,passages:99999,model:'a'.repeat(1000)});
  assert.equal(p.provider,'anthropic');
  assert.equal(p.samples,5);
  assert.equal(p.passages,1);
  assert.equal(p.model.length,200);
  assert.equal(p.excludeWatermarked,true);
});
