const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const Documents = require('../document-store.js');
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const persistence = html.slice(html.indexOf('let docs = [];'), html.indexOf('function ensureDoc(){'));
const deletion = html.slice(html.indexOf('function deleteDoc(id){'), html.indexOf('const sortedDocs ='));

const draft = (id, text) => ({ id, text, name:id, updated:1, dismissed:[], chat:[], versions:[] });
async function seeded() {
  const store = Documents.create(null);
  await store.load();
  const result = await store.save([{ id:'one', baseRevision:null, document:draft('one','Original') }]);
  return { store, document:result.results[0].document };
}
function app(t, store, documents) {
  const nodes = new Map(), messages = [], timers = new Set();
  const context = vm.createContext({
    Store:{ loadDocs:() => store.load(), saveDocs:changes => store.save(changes), status:() => ({ idbOK:false }) },
    ReddlineDocuments:Documents, structuredClone,
    state:{ docId:documents[0]?.id, text:documents[0]?.text }, histories:{},
    capturedRewriteSelection:null, pendingChatTarget:null, editingDocId:null,
    $:id => {
      if (!nodes.has(id)) nodes.set(id, { className:'', textContent:'', title:'', classList:{ contains:() => false } });
      return nodes.get(id);
    },
    toast:message => messages.push(message), renderDocList:() => {}, addEventListener:() => {},
    openDoc:() => {}, newDoc:() => {},
    setTimeout:(fn, ms) => { const timer = setTimeout(fn, ms); timers.add(timer); return timer; }, clearTimeout
  });
  vm.runInContext(persistence + deletion + `
    function sortedDocs(){ return docs; }
    api = {
      init:initial => { docs=initial; documentsReady=true; },
      edit:(id, text, immediate=true) => { docs.find(d=>d.id===id).text=text; return persistDocs(immediate,id); },
      remove:deleteDoc, flush:flushDocsPersist, refresh:refreshDocuments,
      backup:backupDocumentCopies,
      all:()=>docs, active:()=>state.docId,
      pending:()=>dirtyDocuments.size + deletedDocuments.size
    };
  `, context);
  context.api.init(structuredClone(documents));
  t.after(() => timers.forEach(clearTimeout));
  return { api:context.api, messages, context };
}
function deferNextSave(store) {
  const original = store.save;
  let release, entered;
  const ready = new Promise(resolve => { entered = resolve; });
  store.save = changes => {
    store.save = original;
    entered();
    return new Promise(resolve => { release = () => resolve(original(changes)); });
  };
  return { ready, release:() => release() };
}

test('editing while a save is in flight persists the latest text and revision', async t => {
  const { store, document } = await seeded();
  const { api } = app(t, store, [document]);
  const gate = deferNextSave(store);
  const saving = api.edit('one','First keystrokes');
  await gate.ready;
  api.edit('one','Latest keystrokes',false);
  gate.release();
  assert.equal((await saving).ok, true);
  assert.equal(api.pending(), 0);
  const result = await store.load();
  assert.equal(result.documents.length, 1);
  assert.equal(result.documents[0].text, 'Latest keystrokes');
});

test('continued typing during a conflicting save follows the new copy', async t => {
  const { store, document } = await seeded();
  const { api, messages } = app(t, store, [document]);
  await store.save([{ id:'one', baseRevision:document._revision, document:{ ...document, text:'Other tab' } }]);
  const gate = deferNextSave(store);
  const saving = api.edit('one','My first edit');
  await gate.ready;
  api.edit('one','My latest edit',false);
  gate.release();
  await saving;
  const result = await store.load();
  assert.deepEqual(result.documents.map(d=>d.text).sort(), ['My latest edit','Other tab']);
  assert.notEqual(api.active(), 'one');
  assert.equal(api.pending(), 0);
  assert.ok(messages.some(message => message.includes('Both drafts')));
});

test('a failed save keeps pending edits and flush retries them', async t => {
  const { store, document } = await seeded();
  const { api } = app(t, store, [document]);
  const original = store.save;
  store.save = async () => ({ ok:false, durable:false, error:new Error('Disk full') });
  assert.equal((await api.edit('one','Keep this edit')).ok, false);
  assert.equal(api.pending(), 1);
  assert.equal(api.all()[0].text, 'Keep this edit');
  store.save = original;
  assert.equal((await api.flush()).ok, true);
  assert.equal((await store.load()).documents[0].text, 'Keep this edit');
});

test('deleting during an in-flight save uses the resulting revision', async t => {
  const { store, document } = await seeded();
  const { api } = app(t, store, [document]);
  const gate = deferNextSave(store);
  const saving = api.edit('one','New content');
  await gate.ready;
  api.remove('one');
  gate.release();
  await saving;
  assert.deepEqual((await store.load()).documents, []);
  assert.equal(api.pending(), 0);
});

test('refresh discovers other documents without replacing active text or chat objects', async t => {
  const { store, document } = await seeded();
  const { api, messages } = app(t, store, [document]);
  const active = api.all()[0];
  await store.save([{ id:'two', baseRevision:null, document:draft('two','New separate draft') }]);
  await api.refresh();
  assert.equal(api.all().length, 2);
  assert.equal(api.all().find(d=>d.id==='one'), active);
  await store.save([{ id:'one', baseRevision:document._revision, document:{ ...document, text:'External change' } }]);
  await api.refresh();
  assert.equal(api.all().find(d=>d.id==='one').text, 'Original');
  assert.ok(messages.some(message => message.includes('changed in another tab')));
  await api.edit('one','A local edit after notification');
  assert.deepEqual((await store.load()).documents.map(d=>d.text).sort(), [
    'A local edit after notification','External change','New separate draft'
  ]);
});

test('backup keeps both stored changes from other tabs and unsaved local work', async t => {
  const { store, document } = await seeded();
  const { api } = app(t, store, [document]);
  await store.save([{ id:'one', baseRevision:document._revision, document:{ ...document, text:'Saved by another tab' } }]);
  const saved = (await store.load()).documents;
  assert.equal(api.backup(saved)[0].text, 'Saved by another tab');
  const original = store.save;
  store.save = async () => ({ ok:false, durable:false, error:new Error('Quota exceeded') });
  await api.edit('one','Unsaved local work');
  const backup = api.backup(saved);
  assert.deepEqual(backup.map(d=>d.text).sort(), ['Saved by another tab','Unsaved local work']);
  assert.equal(new Set(backup.map(d=>d.id)).size, 2);
  store.save = original;
});
