const LOCK = "justBoerenbridge.storage";
let database;

/**
 * Open or reuse the IndexedDB database used to coordinate writes between tabs.
 *
 * @returns {Promise<IDBDatabase>}
 */
function openDatabase() {
   if (! database) {
      database = new Promise((resolve, reject) => {
         if (! globalThis.indexedDB) {
            reject(new Error("No cross-tab write coordinator"));
            return;
         }
         const request = indexedDB.open("justBoerenbridge-coordination", 1);
         request.onupgradeneeded = () => request.result.createObjectStore("locks");
         request.onsuccess = () => {
            const db = request.result;
            db.onversionchange = () => {
               db.close();
               database = null;
            };
            resolve(db);
         };
         request.onerror = () => {
            database = null;
            reject(request.error);
         };
         request.onblocked = () => {
            database = null;
            reject(new Error("Storage coordination blocked"));
         };
      });
   }
   return database;
}

/**
 * Run a synchronous localStorage write operation while holding a cross-tab lock.
 *
 * Web Locks are preferred when available. IndexedDB transactions are used as a
 * fallback for browsers without the Web Locks API.
 *
 * @param {() => *} callback
 * @returns {Promise<*>}
 */
export async function withWriteLock(callback) {
   if (globalThis.navigator?.locks) {
      return navigator.locks.request(LOCK, callback);
   }
   // Games stay in localStorage. An otherwise empty IDB transaction only serialises
   // cooperating tabs on older Safari versions without Web Locks.
   const db = await openDatabase();
   return new Promise((resolve, reject) => {
      let result, failure;
      const transaction = db.transaction("locks", "readwrite");
      const request = transaction.objectStore("locks").get(LOCK);
      request.onsuccess = () => {
         try {
            result = callback(); // Must be synchronous: all localStorage work is in this task.
            if (result && typeof result.then === "function") {
               failure = new Error("Asynchronous lock callback");
               transaction.abort();
            }
         } catch (error) {
            failure = error;
            transaction.abort();
         }
      };
      transaction.oncomplete = () => resolve(result);
      transaction.onabort =
         transaction.onerror = () => reject(failure || transaction.error || new Error("Storage lock failed"));
   });
}
