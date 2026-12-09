const LOCK = "justBoerenbridge.storage";
let database;
let queue = Promise.resolve();

function openDatabase() {
   if (! database) {
      database = new Promise((resolve, reject) => {
         if (! globalThis.indexedDB) {
            reject(new Error("No cross-tab write coordinator"));
            return;
         }

         const request = indexedDB.open("justBoerenbridge-coordination", 1);

         request.onupgradeneeded = () => {
            request.result.createObjectStore("locks");
         };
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

function runInProcess(callback) {
   const result = queue.then(callback);
   queue = result.catch(() => {});
   return result;
}

function runWithIndexedDb(callback) {
   return openDatabase().then(db => new Promise((resolve, reject) => {
      let result;
      let failure;
      let settled = false;

      const finish = (handler, value) => {
         if (settled) {
            return;
         }
         settled = true;
         handler(value);
      };

      const abort = error => {
         failure = error;
         try {
            transaction.abort();
         } catch (_) {
            // Firefox may have completed the transaction already.
            finish(reject, failure);
         }
      };

      const transaction = db.transaction("locks", "readwrite");
      const request = transaction.objectStore("locks").get(LOCK);

      request.onerror = event => {
         event.preventDefault?.();
         abort(request.error || new Error("Storage lock request failed"));
      };

      request.onsuccess = () => {
         try {
            result = callback();

            if (result && typeof result.then === "function") {
               abort(new Error("Asynchronous lock callback"));
            }
         } catch (error) {
            abort(error);
         }
      };

      transaction.oncomplete = () => finish(resolve, result);
      transaction.onabort = event => {
         event.preventDefault?.();
         finish(reject, failure || transaction.error || new Error("Storage lock failed"));
      };
      transaction.onerror = event => {
         event.preventDefault?.();
         finish(reject, failure || transaction.error || new Error("Storage lock failed"));
      };
   }));
}

export async function withWriteLock(callback) {
   return runInProcess(async () => {
      if (! globalThis.navigator?.locks) {
         return runWithIndexedDb(callback);
      }

      const outcome = await navigator.locks.request(LOCK, async () => {
         try {
            return {
               ok : true, value : await callback()
            };
         } catch (error) {
            return {
               ok : false, error
            };
         }
      });

      if (! outcome.ok) {
         throw outcome.error;
      }

      return outcome.value;
   });
}
