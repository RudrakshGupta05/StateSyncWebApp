const DB_NAME = "formflow-statesync-v1";
const DB_VERSION = 1;

const STORES = {
  FORMS: "forms",
  RESPONSES: "responses",
  SYNC_QUEUE: "syncQueue",
  RESUME_STATE: "resumeState",
  ACTION_HISTORY: "actionHistory",
};

let dbPromise = null;

function openDb() {
  if (typeof window === "undefined" || !window.indexedDB) {
    return Promise.reject(new Error("IndexedDB is not available"));
  }
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve, reject) => {
    const request = window.indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = (event) => {
      const db = event.target.result;
      if (!db.objectStoreNames.contains(STORES.FORMS)) {
        const forms = db.createObjectStore(STORES.FORMS, { keyPath: "localId" });
        forms.createIndex("ownerId", "ownerId", { unique: false });
      }
      if (!db.objectStoreNames.contains(STORES.RESPONSES)) {
        const responses = db.createObjectStore(STORES.RESPONSES, {
          keyPath: "localId",
        });
        responses.createIndex("ownerId", "ownerId", { unique: false });
        responses.createIndex("formLocalId", "formLocalId", { unique: false });
      }
      if (!db.objectStoreNames.contains(STORES.SYNC_QUEUE)) {
        const queue = db.createObjectStore(STORES.SYNC_QUEUE, {
          keyPath: "operationId",
        });
        queue.createIndex("ownerId", "ownerId", { unique: false });
        queue.createIndex("createdAt", "createdAt", { unique: false });
      }
      if (!db.objectStoreNames.contains(STORES.RESUME_STATE)) {
        db.createObjectStore(STORES.RESUME_STATE, { keyPath: "key" });
      }
      if (!db.objectStoreNames.contains(STORES.ACTION_HISTORY)) {
        const history = db.createObjectStore(STORES.ACTION_HISTORY, {
          keyPath: "id",
        });
        history.createIndex("ownerId", "ownerId", { unique: false });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => {
      dbPromise = null;
      reject(request.error || new Error("Failed to open IndexedDB"));
    };
  });

  return dbPromise;
}

function runTx(storeName, mode, operation) {
  return openDb().then(
    (db) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction(storeName, mode);
        const store = tx.objectStore(storeName);
        let result;
        try {
          const req = operation(store);
          if (req && typeof req.onsuccess !== "undefined") {
            req.onsuccess = () => {
              result = req.result;
            };
          }
        } catch (err) {
          reject(err);
          return;
        }
        tx.oncomplete = () => resolve(result);
        tx.onerror = () =>
          reject(tx.error || new Error(`IndexedDB error on ${storeName}`));
        tx.onabort = () =>
          reject(tx.error || new Error(`IndexedDB aborted on ${storeName}`));
      }),
  );
}

export async function idbGet(storeName, key) {
  return runTx(storeName, "readonly", (store) => store.get(key));
}

export async function idbGetAll(storeName) {
  return runTx(storeName, "readonly", (store) => store.getAll());
}

export async function idbPut(storeName, value) {
  await runTx(storeName, "readwrite", (store) => store.put(value));
  return value;
}

export async function idbDelete(storeName, key) {
  await runTx(storeName, "readwrite", (store) => store.delete(key));
}

export async function listLocalForms(ownerId) {
  const all = (await idbGetAll(STORES.FORMS)) || [];
  return all
    .filter((item) => item.ownerId === ownerId)
    .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
}

export async function getLocalForm(localId) {
  return idbGet(STORES.FORMS, localId);
}

export async function saveLocalForm(formRecord) {
  return idbPut(STORES.FORMS, formRecord);
}

export async function deleteLocalForm(localId) {
  return idbDelete(STORES.FORMS, localId);
}

export async function listLocalResponses(ownerId, formLocalId) {
  const all = (await idbGetAll(STORES.RESPONSES)) || [];
  return all
    .filter(
      (item) =>
        item.ownerId === ownerId &&
        (!formLocalId ||
          item.formLocalId === formLocalId ||
          item.formId === formLocalId),
    )
    .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
}

export async function getLocalResponse(localId) {
  return idbGet(STORES.RESPONSES, localId);
}

export async function saveLocalResponse(responseRecord) {
  return idbPut(STORES.RESPONSES, responseRecord);
}

export async function deleteLocalResponse(localId) {
  return idbDelete(STORES.RESPONSES, localId);
}

export async function listQueuedOperations(ownerId) {
  const all = (await idbGetAll(STORES.SYNC_QUEUE)) || [];
  return all
    .filter((op) => op.ownerId === ownerId)
    .sort((a, b) => a.createdAt - b.createdAt);
}

export async function putQueuedOperation(op) {
  return idbPut(STORES.SYNC_QUEUE, op);
}

export async function deleteQueuedOperation(operationId) {
  return idbDelete(STORES.SYNC_QUEUE, operationId);
}

export async function getLocalResumeValue(key) {
  const row = await idbGet(STORES.RESUME_STATE, key);
  return row ? row.value : null;
}

export async function setLocalResumeValue(key, value) {
  await idbPut(STORES.RESUME_STATE, {
    key,
    value,
    updatedAt: Date.now(),
  });
  return value;
}

export async function appendActionHistory(ownerId, entry) {
  const record = {
    id:
      entry.id ||
      `hist-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    ownerId,
    timestamp: entry.timestamp || Date.now(),
    kind: entry.kind || "info",
    label: entry.label,
    detail: entry.detail || "",
  };
  await idbPut(STORES.ACTION_HISTORY, record);

  const existing = await listActionHistory(ownerId, 120);
  if (existing.length > 80) {
    const stale = existing.slice(80);
    await Promise.all(
      stale.map((item) => idbDelete(STORES.ACTION_HISTORY, item.id)),
    );
  }
  return record;
}

export async function listActionHistory(ownerId, limit = 40) {
  const all = (await idbGetAll(STORES.ACTION_HISTORY)) || [];
  return all
    .filter((item) => item.ownerId === ownerId)
    .sort((a, b) => b.timestamp - a.timestamp)
    .slice(0, limit);
}

export { STORES };

