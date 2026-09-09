/* Per-document persistence. All revision checks and writes share one IndexedDB
   transaction, so another tab cannot change a record between the two steps. */
const ReddlineDocuments = (() => {
  const PREFIX = 'document:';
  const MIGRATED = 'document-store-version';
  const clone = value => structuredClone(value);
  const revision = () => typeof crypto !== 'undefined' && crypto.randomUUID
    ? crypto.randomUUID() : `${Date.now()}_${Math.random().toString(36).slice(2)}_${Math.random().toString(36).slice(2)}`;
  const isDocumentKey = key => typeof key === 'string' && key.startsWith(PREFIX);

  function copyDocument(document, id = document.id) {
    const copy = clone(document);
    copy.id = id;
    delete copy._deleted;
    for (const message of copy.chat || []) {
      if (message.edit) message.edit.docId = id;
    }
    return copy;
  }

  function create(db) {
    const memory = new Map();
    // Queue request callbacks inside the transaction; never await between an
    // IndexedDB read and its dependent write (which would close the transaction).
    function transaction(work) {
      if (!db) {
        const staged = new Map([...memory].map(([key, value]) => [key, clone(value)]));
        let result = {};
        try {
          work({
            get:(key, done) => done(clone(staged.get(key))),
            all:done => done([...staged].filter(([key]) => isDocumentKey(key)).map(([,value]) => clone(value))),
            put:(key, value) => staged.set(key, clone(value)),
            remove:key => staged.delete(key),
            done:value => { result = value; }
          });
          memory.clear();
          staged.forEach((value, key) => memory.set(key, value));
          return Promise.resolve({ ok:true, durable:false, ...result });
        } catch(error) { return Promise.resolve({ ok:false, durable:false, error }); }
      }
      return new Promise(resolve => {
        let result = {}, tx, failure;
        try {
          tx = db.transaction('kv', 'readwrite');
          const store = tx.objectStore('kv');
          const guarded = fn => event => {
            try { fn(event.target.result); }
            catch(error) { failure = error; tx.abort(); }
          };
          tx.oncomplete = () => resolve({ ok:true, durable:true, ...result });
          tx.onabort = () => resolve({ ok:false, durable:false, error:failure || tx.error || new Error('Document save was aborted') });
          work({
            get:(key, done) => { store.get(key).onsuccess = guarded(done); },
            all:done => {
              store.getAll(IDBKeyRange.bound(PREFIX, PREFIX + '\uffff')).onsuccess = guarded(done);
            },
            put:(key, value) => store.put(value, key),
            remove:key => store.delete(key),
            done:value => { result = value; }
          });
        } catch(error) {
          if (tx) { failure = error; tx.abort(); }
          else resolve({ ok:false, durable:false, error });
        }
      });
    }

    function load() {
      return transaction(io => {
        io.get(MIGRATED, migrated => {
          if (migrated) {
            io.all(records => io.done({ documents:records.filter(record => !record._deleted) }));
            return;
          }
          io.get('docs', saved => io.get('doc', legacy => io.get('chat', chat => {
            const documents = Array.isArray(saved) ? clone(saved) : [];
            if (!documents.length && typeof legacy === 'string' && legacy.trim()) {
              documents.push({ id:'legacy', name:legacy.trim().split('\n')[0].slice(0,48), text:legacy, updated:Date.now() });
            }
            const latest = [...documents].sort((a,b) => b.updated - a.updated)[0];
            if (latest && Array.isArray(chat) && !latest.chat?.length) latest.chat = chat;
            for (const document of documents) {
              document._revision = revision();
              io.put(PREFIX + document.id, document);
            }
            // The old array is no longer authoritative. An already-open old
            // release writing it cannot overwrite the migrated records.
            ['docs','doc','chat'].forEach(io.remove);
            io.put(MIGRATED, 1);
            io.done({ documents });
          })));
        });
      });
    }

    function save(changes) {
      return transaction(io => {
        const results = [];
        io.done({ results });
        for (const change of changes) {
          io.get(PREFIX + change.id, current => {
            const matches = (current?._revision || null) === change.baseRevision;
            if (change.deleted) {
              if (matches && current && !current._deleted) {
                io.put(PREFIX + change.id, { id:change.id, _deleted:true, _revision:revision() });
              }
              results.push({ id:change.id, deleted:true,
                conflict:!!current && !current._deleted && !matches,
                current:current && !current._deleted ? current : null });
              return;
            }
            const conflict = !matches;
            const document = copyDocument(change.document, conflict ? revision() : change.id);
            document._revision = revision();
            if (conflict) {
              document.name = `${document.name || 'Untitled'} (conflict copy)`;
              document.customName = true;
              document.updated = Date.now();
            }
            io.put(PREFIX + document.id, document);
            results.push({ id:change.id, document, conflict,
              current:current && !current._deleted ? current : null });
          });
        }
      });
    }

    // Restore and clear must replace the collection atomically with settings.
    // Tombstones and fresh revisions prevent older tabs from resurrecting or
    // overwriting documents after a clear, deletion, or restore.
    function replace(documents, entries = [], removeKeys = []) {
      return transaction(io => io.all(records => {
        for (const record of records) {
          io.put(PREFIX + record.id, { id:record.id, _deleted:true, _revision:revision() });
        }
        const saved = documents.map(document => ({ ...copyDocument(document), _revision:revision() }));
        for (const document of saved) io.put(PREFIX + document.id, document);
        for (const [key, value] of entries) io.put(key, value);
        ['docs','doc','chat', ...removeKeys].forEach(io.remove);
        io.put(MIGRATED, 1);
        io.done({ documents:saved });
      }));
    }

    return { load, save, replace };
  }
  return { create, copyDocument, newId:revision };
})();

if (typeof module !== 'undefined') module.exports = ReddlineDocuments;
