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

      const transaction = db.transaction("locks", "readwrite");
      const request = transaction.objectStore("locks").get(LOCK);

      request.onsuccess = () => {
         try {
            result = callback();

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
         transaction.onerror = () => reject(
            failure || transaction.error || new Error("Storage lock failed")
         );
   }));
}

export async function withWriteLock(callback) {
   return runInProcess(async () => {
      if (globalThis.navigator?.locks) {
         return navigator.locks.request(LOCK, callback);
      }

      return runWithIndexedDb(callback);
   });
}
