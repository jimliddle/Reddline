const { test } = require('node:test');
const assert = require('node:assert/strict');
const { indexedDB, IDBKeyRange } = require('fake-indexeddb');
const Documents = require('../document-store.js');
global.IDBKeyRange = IDBKeyRange;

async function open(name = crypto.randomUUID()) {
  const db = await new Promise((resolve, reject) => {
    const request = indexedDB.open(name, 1);
    request.onupgradeneeded = () => request.result.createObjectStore('kv');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return { db, store:Documents.create(db) };
}
async function put(db, key, value) {
  await new Promise((resolve, reject) => {
    const tx = db.transaction('kv', 'readwrite');
    tx.objectStore('kv').put(value, key);
    tx.oncomplete = resolve;
    tx.onabort = () => reject(tx.error);
  });
}
async function get(db, key) {
  return new Promise((resolve, reject) => {
    const request = db.transaction('kv').objectStore('kv').get(key);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
const draft = (id, text) => ({ id, text, name:id, updated:1, dismissed:[], chat:[], versions:[] });
const change = document => ({ id:document.id, baseRevision:document._revision || null, document });
async function save(store, document) {
  const result = await store.save([change(document)]);
  assert.equal(result.ok, true);
  return result.results[0].document;
}
async function documents(store) {
  const result = await store.load();
  assert.equal(result.ok, true);
  return result.documents;
}
async function tabs(t) {
  const name = crypto.randomUUID();
  const first = await open(name), second = await open(name);
  t.after(() => { first.db.close(); second.db.close(); });
  await Promise.all([documents(first.store), documents(second.store)]);
  return [first, second];
}

test('an older tab saving one document retains documents created in another tab', async t => {
  const [a, b] = await tabs(t);
  const original = await save(a.store, draft('first', 'Original first draft'));
  const stale = structuredClone(original);
  await save(a.store, draft('second', 'A new, separate draft'));
  await save(b.store, { ...stale, text:'Edited in the older tab' });
  assert.deepEqual((await documents(a.store)).map(d => [d.id, d.text]), [
    ['first', 'Edited in the older tab'], ['second', 'A new, separate draft']
  ]);
});

test('simultaneous saves to different documents both survive', async t => {
  const [a, b] = await tabs(t);
  await Promise.all([save(a.store, draft('a', 'First')), save(b.store, draft('b', 'Second'))]);
  assert.deepEqual((await documents(a.store)).map(d => d.text).sort(), ['First', 'Second']);
});

test('concurrent edits to the same revision preserve both complete drafts', async t => {
  const [a, b] = await tabs(t);
  const original = await save(a.store, draft('shared', 'Original'));
  const left = { ...original, text:'Left edit', versions:[{ text:'Original', ts:1 }] };
  const right = { ...original, text:'Right edit', dismissed:['intentional wording'],
    chat:[{ role:'ai', text:'Advice', edit:{ docId:'shared', after:'Suggestion' } }] };
  const result = await Promise.all([a.store.save([change(left)]), b.store.save([change(right)])]);
  assert.ok(result.every(item => item.ok));
  assert.equal(result.flatMap(item => item.results).filter(item => item.conflict).length, 1);
  const all = await documents(a.store);
  assert.deepEqual(all.map(d => d.text).sort(), ['Left edit', 'Right edit']);
  const rightSaved = all.find(d => d.text === 'Right edit');
  assert.deepEqual(rightSaved.dismissed, ['intentional wording']);
  assert.equal(rightSaved.chat[0].edit.docId, rightSaved.id);
  assert.deepEqual(all.find(d => d.text === 'Left edit').versions, left.versions);
  const conflict = all.find(d => d.id !== 'shared');
  assert.match(conflict.name, /conflict copy/);
  await save(b.store, { ...conflict, text:'Continued on the conflict copy' });
  assert.equal((await documents(a.store)).length, 2);
});

test('an unrelated save cannot resurrect a deleted document', async t => {
  const [a, b] = await tabs(t);
  const removed = await save(a.store, draft('removed', 'Delete this'));
  const other = await save(a.store, draft('other', 'Keep this'));
  const result = await a.store.save([{ id:removed.id, baseRevision:removed._revision, deleted:true }]);
  assert.equal(result.ok, true);
  await save(b.store, { ...other, text:'Edited elsewhere' });
  assert.deepEqual((await documents(a.store)).map(d => d.id), ['other']);
  const recovered = await save(b.store, { ...removed, text:'Unsaved work in an older tab' });
  assert.notEqual(recovered.id, removed.id);
  assert.match(recovered.name, /conflict copy/);
});

test('a stale delete does not destroy newer edits', async t => {
  const [a, b] = await tabs(t);
  const original = await save(a.store, draft('shared', 'Original'));
  await save(a.store, { ...original, text:'New work' });
  const result = await b.store.save([{ id:'shared', baseRevision:original._revision, deleted:true }]);
  assert.equal(result.ok, true);
  assert.equal(result.results[0].conflict, true);
  assert.equal((await documents(a.store))[0].text, 'New work');
});

test('backup restore invalidates stale revisions while keeping settings atomic', async t => {
  const [a, b] = await tabs(t);
  const old = await save(a.store, draft('shared', 'Before restore'));
  const result = await a.store.replace([draft('shared', 'Restored text')], [['mode','rules']]);
  assert.equal(result.ok, true);
  assert.equal(await get(a.db, 'mode'), 'rules');
  await save(b.store, { ...old, text:'Work from the older tab' });
  assert.deepEqual((await documents(a.store)).map(d => d.text).sort(), ['Restored text', 'Work from the older tab']);
});

test('clear retains deletion revisions and removes voice data', async t => {
  const [a, b] = await tabs(t);
  const old = await save(a.store, draft('shared', 'Before clear'));
  await put(a.db, 'voice', { samples:['sample'] });
  assert.equal((await a.store.replace([], [], ['voice'])).ok, true);
  assert.deepEqual(await documents(a.store), []);
  assert.equal(await get(a.db, 'voice'), undefined);
  const copy = await save(b.store, { ...old, text:'Continued writing' });
  assert.notEqual(copy.id, old.id);
});

test('migration preserves documents, versions, chat and is performed only once', async t => {
  const { db, store } = await open();
  t.after(() => db.close());
  const old = { ...draft('legacy-id','Existing writing'), versions:[{ ts:1, text:'Earlier writing' }], voiceProfileId:'formal' };
  await put(db, 'docs', [old]);
  await put(db, 'chat', [{ role:'user', text:'Existing chat' }]);
  const [migrated] = await documents(store);
  assert.deepEqual(migrated.versions, old.versions);
  assert.equal(migrated.voiceProfileId, 'formal');
  assert.equal(migrated.chat[0].text, 'Existing chat');
  assert.ok(migrated._revision);
  assert.equal(await get(db, 'docs'), undefined);
  // An old release still open must not overwrite the new document records.
  await put(db, 'docs', [draft('legacy-id','Obsolete array')]);
  assert.equal((await documents(store))[0].text, 'Existing writing');
});

test('pre-library single-document migration also keeps chat', async t => {
  const { db, store } = await open();
  t.after(() => db.close());
  await put(db, 'doc', 'An old single document');
  await put(db, 'chat', [{ role:'ai', text:'An old reply' }]);
  const [migrated] = await documents(store);
  assert.equal(migrated.text, 'An old single document');
  assert.equal(migrated.chat[0].text, 'An old reply');
});

test('a failed transaction commits none of its document changes', async t => {
  const [a] = await tabs(t);
  const old = await save(a.store, draft('first', 'Original'));
  const result = await a.store.save([
    change({ ...old, text:'Must roll back' }),
    change({ ...draft('second', 'Invalid'), unclonable:() => {} })
  ]);
  assert.equal(result.ok, false);
  assert.deepEqual((await documents(a.store)).map(d => d.text), ['Original']);
  await save(a.store, { ...old, text:'Retry succeeded' });
  assert.equal((await documents(a.store))[0].text, 'Retry succeeded');
});

test('session-only storage supports the same save, conflict and restore behavior', async () => {
  const store = Documents.create(null);
  assert.equal((await store.load()).durable, false);
  const original = await save(store, draft('one', 'Original'));
  await save(store, { ...original, text:'First edit' });
  await save(store, { ...original, text:'Stale edit' });
  assert.equal((await documents(store)).length, 2);
  assert.equal((await store.replace([draft('restored','Restored')])).durable, false);
  assert.equal((await documents(store))[0].text, 'Restored');
});
