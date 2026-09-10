const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ReddlineDocuments = require('../document-store.js');
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
function section(start, end) {
  const from = html.indexOf(start), to = html.indexOf(end, from + start.length);
  assert.ok(from >= 0 && to > from, `Source section: ${start}`);
  return html.slice(from, to);
}
const source = [
  section('const VOCAB =', '/* =========================================================================\n   App state + render'),
  section('function makeUndoEntry(', 'function openDoc('),
  section('function keyOf(', 'function render(){'),
  section('function suggestedReplacement(', 'function closeResolve('),
  section('function actOn(', "$('btnFixAll').onclick"),
  section('function syncEditorText(){', 'function finishTypingRender(){'),
  section("$('btnUndo').onclick", "$('btnDocs').onclick"),
  section('function scannerFlagContext(', 'function formatScannerFlags('),
  section('function passageBoundsForMark(', 'function rewriteSelectionCutsWord('),
  section('async function fixAllDocument(){', '/* Chat is stored per document. */')
].join('\n');

function editor(text, options={}) {
  const nodes = new Map(), messages = [], requests = [], saved = [];
  const state = { text, docId:'test-document', mode:options.mode || 'rules', dismissed:new Set(),
    rulesOff:new Set(), customWords:options.customWords || '', marks:[], history:[], busy:false };
  const node = id => {
    if (!nodes.has(id)) nodes.set(id, {
      innerHTML:'', textContent:'', innerText:'', hidden:false, disabled:false, style:{},
      classList:{ add(){}, remove(){}, contains(){ return false; } },
      querySelectorAll:() => [], addEventListener(){}, focus(){}
    });
    return nodes.get(id);
  };
  const context = vm.createContext({
    state, ReddlineDocuments, structuredClone, $:node, window:{},
    docEl:node('docEl'), histories:{}, typeTimer:null, typingSessionActive:false, typingSessionBefore:'',
    MAX_HISTORY_ENTRIES:40, MAX_HISTORY_PER_DOC_CHARS:4000000, MAX_HISTORY_TOTAL_CHARS:12000000,
    lastHistoryLimitNotice:0, clearTimeout, requestAnimationFrame:fn => fn(),
    render(){}, hideTip(){}, ensureDoc:() => ({}), persistDocs(){},
    docSave:next => saved.push({ text:next, dismissed:[...state.dismissed] }),
    toast:message => messages.push(message), snapshotDoc(){}, addChat(){},
    busy:value => { state.busy = value; }, hasGenerativeAI:() => state.mode === 'ai',
    editorSystemPrompt:() => '', voiceBlock:() => '', combinedVoiceScore:() => null,
    callLLMWithRetry:async content => {
      requests.push(content[0].content);
      if (!options.respond) throw new Error('Unexpected provider request');
      const passage = content[0].content.match(/PASSAGE:\n<<<\n([\s\S]*?)\n>>>/)[1];
      return options.respond(passage, content[0].content, state);
    }
  });
  vm.runInContext(source + `
    api = { scan, activeScan, keyOf, actOn, fixAllDocument, applyRemainingAutofixes,
      dismissalRanges, encodeDismissals, remapDismissals, protectDismissedPassage,
      setText, rescan, syncEditorText, autofixNeedsAI, autoFixWithAI,
      hasProposal:()=>pendingRewrite !== null };
  `, context);
  const api = context.api;
  api.rescan();
  const mark = (word, occurrence=0) => api.scan(state.text).filter(item => item.text.trim() === word)[occurrence];
  const dismiss = (word, occurrence=0) => {
    const finding = mark(word, occurrence);
    assert.ok(finding, `Expected a flag for ${word}`);
    api.actOn(finding, 'dismiss');
  };
  return { api, state, nodes, node, messages, requests, saved, mark, dismiss,
    accept:() => node('diffAccept').onclick(), undo:() => node('btnUndo').onclick() };
}

test('Rules only Fix all keeps dismissed wording and reports only active findings', async () => {
  const app = editor('The landscape has changed. We use robust tools.');
  app.dismiss('landscape');
  await app.api.fixAllDocument();
  assert.equal(app.node('diffBody').textContent, 'The landscape has changed. We use solid tools.');
  assert.match(app.node('diffVoice').innerHTML, /^flags 1 → .*0/);
  assert.match(app.node('diffNote').textContent, /All 1 flags/);
  app.accept();
  assert.equal(app.state.text, 'The landscape has changed. We use solid tools.');
  assert.equal(app.state.marks.length, 0);
  assert.equal(app.api.scan(app.state.text).length, 1);
  // Persisted dismissals remain valid after a save/load or JSON backup round trip.
  app.state.dismissed = new Set(JSON.parse(JSON.stringify(app.saved.at(-1).dismissed)));
  app.api.rescan();
  assert.equal(app.state.marks.length, 0);
});

test('fixing earlier repeated words keeps the dismissed occurrence anchored, including Undo', async () => {
  const app = editor('We leverage tools. They leverage tools. You leverage tools.');
  app.dismiss('leverage', 1);
  await app.api.fixAllDocument();
  app.accept();
  assert.equal(app.state.text, 'We use tools. They leverage tools. You use tools.');
  assert.equal(app.state.marks.length, 0);
  assert.equal(app.api.dismissalRanges(app.state.text, app.state.dismissed)[0].start, app.state.text.indexOf('leverage'));
  app.undo();
  assert.equal(app.state.text, 'We leverage tools. They leverage tools. You leverage tools.');
  assert.deepEqual(Array.from(app.state.marks, mark=>mark.start), [3,44]);
});

test('legacy occurrence-key dismissals migrate when bulk fixes shift later occurrences', async () => {
  const app = editor('We leverage tools. They leverage tools. You leverage tools.');
  app.state.dismissed.add(app.api.keyOf(app.mark('leverage',1)));
  await app.api.fixAllDocument();
  app.accept();
  assert.equal(app.state.text, 'We use tools. They leverage tools. You use tools.');
  assert.equal(app.state.marks.length, 0);
  assert.ok([...app.state.dismissed].every(value => value.startsWith('range:')));
});

test('dismissed punctuation is excluded from safe local fixes', async () => {
  const app = editor('We work — carefully. They work — quickly.');
  app.dismiss('—');
  await app.api.fixAllDocument();
  app.accept();
  assert.equal(app.state.text, 'We work — carefully. They work - quickly.');
  assert.equal(app.state.marks.length, 0);
});

test('Undo also preserves dismissals made after the most recent text edit', () => {
  const app = editor('We use robust tools.');
  app.api.setText('Today, we use robust tools.');
  app.dismiss('robust');
  app.undo();
  assert.equal(app.state.text, 'We use robust tools.');
  assert.equal(app.state.marks.length, 0);
});

for (const mode of ['rules','ai']) {
  test(`${mode}: all-dismissed documents produce no rewrite or provider call`, async () => {
    const app = editor('We use robust tools.', { mode });
    app.dismiss('robust');
    await app.api.fixAllDocument();
    assert.equal(app.requests.length, 0);
    assert.equal(app.api.hasProposal(), false);
    assert.equal(app.state.text, 'We use robust tools.');
    assert.match(app.messages.at(-1), /no current flags/);
  });
}

test('AI Fix all leaves a dismissed contextual flag out of provider requests', async () => {
  const app = editor("Here's the thing, the landscape has changed.", { mode:'ai' });
  app.dismiss("Here's the thing,");
  await app.api.fixAllDocument();
  assert.equal(app.requests.length, 0);
  app.accept();
  assert.equal(app.state.text, "Here's the thing, the field has changed.");
  assert.equal(app.state.marks.length, 0);
});

test('AI single-flag fixes in the same sentence retain protected wording', async () => {
  const app = editor("Here's the thing, the landscape has changed.", {
    mode:'ai', respond:passage => passage.replace("Here's the thing, the", 'The')
  });
  app.dismiss('landscape');
  await app.api.fixAllDocument();
  assert.equal(app.requests.length, 1);
  assert.match(app.requests[0], /PROTECTED WORDING/);
  app.accept();
  assert.equal(app.state.text, 'The landscape has changed.');
  assert.equal(app.state.marks.length, 0);
});

test('grouped AI fixes retain dismissed wording and update dismissal positions', async () => {
  const app = editor("Here's the thing, the landscape follows a zigzag path.", {
    mode:'ai', customWords:'zigzag',
    respond:passage => passage.replace("Here's the thing, the", 'The').replace('zigzag','curved')
  });
  app.dismiss('landscape');
  await app.api.fixAllDocument();
  assert.equal(app.requests.length, 1);
  assert.match(app.requests[0], /Fix all 2 listed scanner flags/);
  app.accept();
  assert.equal(app.state.text, 'The landscape follows a curved path.');
  assert.equal(app.state.marks.length, 0);
});

test('AI edits which remove protected wording are rejected', async () => {
  const text = "Here's the thing, the landscape has changed.";
  const app = editor(text, { mode:'ai', respond:() => 'The field has changed.' });
  app.dismiss('landscape');
  await app.api.fixAllDocument();
  assert.equal(app.state.text, text);
  assert.equal(app.api.hasProposal(), false);
  assert.match(app.messages.at(-1), /wording you dismissed/);
});

test('AI rescanning does not retarget a later dismissed occurrence of the same rule', async () => {
  const app = editor("Here's the thing, one is ready. Here's the thing, two are ready.", {
    mode:'ai', respond:passage => passage.replace("Here's the thing, one", 'One')
  });
  app.dismiss("Here's the thing,",1);
  await app.api.fixAllDocument();
  assert.equal(app.requests.length, 1);
  app.accept();
  assert.equal(app.state.text, "One is ready. Here's the thing, two are ready.");
  assert.equal(app.state.marks.length, 0);
});

test('protected placeholders cannot be duplicated or reordered', () => {
  const app = editor('We use robust tools in this landscape.');
  app.dismiss('robust');
  app.dismiss('landscape');
  const protectedText = app.api.protectDismissedPassage(app.state.text,
    { start:0, end:app.state.text.length }, app.state.dismissed);
  const tokens = protectedText.passage.match(/\{\{REDDLINE_KEEP_[^}]+\}\}/g);
  assert.equal(tokens.length, 2);
  assert.throws(() => protectedText.restore(protectedText.passage + tokens[0]), /dismissed/);
  assert.throws(() => protectedText.restore(tokens[1] + ' ' + tokens[0]), /dismissed/);
});

test('protected punctuation retains its original boundary whitespace', () => {
  const app = editor(' — we work.');
  app.dismiss('—');
  const protection = app.api.protectDismissedPassage(app.state.text,
    { start:0, end:app.state.text.length }, app.state.dismissed);
  const restored = protection.restore(protection.passage);
  assert.equal(restored.text, app.state.text);
  assert.equal(app.api.activeScan(restored.text, restored.dismissed).length, 0);
});

test('changing a dismissal while the diff is open invalidates the old proposal', async () => {
  const app = editor('The landscape has changed. We use robust tools.');
  await app.api.fixAllDocument();
  app.dismiss('landscape');
  app.accept();
  assert.equal(app.state.text, 'The landscape has changed. We use robust tools.');
  assert.equal(app.api.hasProposal(), false);
  assert.match(app.messages.at(-1), /flag choices changed/);
});

test('changing a dismissal while AI is running discards the returned proposal', async () => {
  let finish;
  const app = editor("Here's the thing, one is ready.", {
    mode:'ai', respond:() => new Promise(resolve => { finish = resolve; })
  });
  const running = app.api.fixAllDocument();
  app.dismiss("Here's the thing,");
  finish('One is ready.');
  await running;
  assert.equal(app.api.hasProposal(), false);
  assert.equal(app.state.text, "Here's the thing, one is ready.");
  assert.match(app.messages.at(-1), /flag choices changed/);
});

test('typing before a dismissed passage moves its anchor; editing it makes it eligible again', () => {
  const app = editor('We use robust tools.');
  app.dismiss('robust');
  app.node('docEl').innerText = 'Today, we use robust tools.';
  app.api.syncEditorText();
  app.api.rescan();
  assert.equal(app.state.marks.length, 0);
  app.api.setText('Today, we use robust and seamless tools.');
  assert.deepEqual(Array.from(app.state.marks, mark=>mark.text), ['seamless']);
  app.api.setText('Today, we use robustly and seamless tools.');
  assert.equal(app.state.dismissed.size, 0);
});

test('disabling a rule applies to all occurrences; dismissal applies only to one', () => {
  const app = editor('We leverage tools. They leverage tools.');
  app.dismiss('leverage');
  assert.equal(app.state.marks.length, 1);
  app.state.rulesOff.add('vocab');
  app.api.rescan();
  assert.equal(app.state.marks.length, 0);
  app.state.rulesOff.delete('vocab');
  app.api.rescan();
  assert.equal(app.state.marks.length, 1);
});

test('a new broader flag cannot overwrite a dismissed passage inside it', () => {
  const app = editor('The landscape has changed.');
  app.dismiss('landscape');
  app.state.customWords = 'The landscape has changed';
  app.api.rescan();
  assert.equal(app.state.marks.length, 0);
  const proposal = app.api.applyRemainingAutofixes(app.state.text);
  assert.equal(proposal.text, app.state.text);
});
