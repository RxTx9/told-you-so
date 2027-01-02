const DATABASE_NAME = "status-site-device-keys";
const STORE_NAME = "keys";
const MONTHS_KEY = "status-site-months";

// Every exported function obtains its storage object inside its own try/catch:
// a browser that hides or blocks storage degrades to "not remembered" and
// never rejects the unlock or the forget action.

function openDatabase(indexedDb) {
  const factory = indexedDb ?? globalThis.indexedDB;
  if (!factory) {
    return Promise.reject(new Error("IndexedDB is unavailable"));
  }
  return new Promise((resolve, reject) => {
    const request = factory.open(DATABASE_NAME, 1);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(STORE_NAME)) {
        database.createObjectStore(STORE_NAME, { keyPath: "salt" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Could not open device storage"));
    request.onblocked = () => reject(new Error("Device storage is blocked"));
  });
}

// Runs `operate(store)` in one transaction and resolves, once it has
// completed, with the result of the request `operate` returns (if any).
async function inStore(indexedDb, mode, operate) {
  const database = await openDatabase(indexedDb);
  try {
    return await new Promise((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, mode);
      const fail = () => reject(transaction.error ?? new Error("Device storage failed"));
      transaction.onerror = fail;
      transaction.onabort = fail;
      const request = operate(transaction.objectStore(STORE_NAME));
      transaction.oncomplete = () => resolve(request?.result);
    });
  } finally {
    database.close();
  }
}

function deleteOtherSalts(store, saltKey) {
  const request = store.getAllKeys();
  request.onsuccess = () => {
    for (const storedSalt of request.result) {
      if (storedSalt !== saltKey) store.delete(storedSalt);
    }
  };
}

export async function loadRememberedKey(saltKey, indexedDb) {
  try {
    const record = await inStore(indexedDb, "readonly", (store) => store.get(saltKey));
    return record?.key ?? null;
  } catch {
    return null;
  }
}

// Stores the key for this salt and drops keys remembered under other salts.
export async function rememberKey(saltKey, key, indexedDb) {
  try {
    await inStore(indexedDb, "readwrite", (store) => {
      deleteOtherSalts(store, saltKey);
      store.put({ salt: saltKey, key });
    });
    return true;
  } catch {
    return false;
  }
}

// After an unlock that is not remembered: drops keys remembered under other salts.
export async function forgetOtherKeys(saltKey, indexedDb) {
  try {
    await inStore(indexedDb, "readwrite", (store) => {
      deleteOtherSalts(store, saltKey);
    });
    return true;
  } catch {
    return false;
  }
}

// "Forget on this device": drops every remembered key, whatever its salt.
export async function forgetAllKeys(indexedDb) {
  try {
    await inStore(indexedDb, "readwrite", (store) => {
      store.clear();
    });
    return true;
  } catch {
    return false;
  }
}

export function readMonthPreference(storage) {
  try {
    const target = storage ?? globalThis.localStorage;
    const value = Number(target.getItem(MONTHS_KEY));
    return Number.isSafeInteger(value) && value > 0 ? value : null;
  } catch {
    return null;
  }
}

export function writeMonthPreference(months, storage) {
  try {
    const target = storage ?? globalThis.localStorage;
    target.setItem(MONTHS_KEY, String(months));
    return true;
  } catch {
    return false;
  }
}
