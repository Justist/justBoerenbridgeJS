/**
 * Fail only game-record writes in this document. Return an idempotent restore function.
 * Call after the exact setup step required by the scenario; this does not survive reload.
 */
export async function failGameWrites(page) {
   const undo = await page.evaluateHandle(() => {
      const original = Storage.prototype.setItem;
      Storage.prototype.setItem = function(key, value) {
         if (key.startsWith("justBoerenbridge.game.")) {
            throw new DOMException("quota", "QuotaExceededError");
         }
         return original.call(this, key, value);
      };
      return () => { Storage.prototype.setItem = original; };
   });
   let restored = false;
   return async () => {
      if (restored) {
         return;
      }
      restored = true;
      try {
         await undo.evaluate(restore => restore());
      } finally {
         await undo.dispose();
      }
   };
}

/** Restore even if an assertion fails; retry scenarios may restore earlier themselves. */
export async function withGameWriteFailure(page, action) {
   const restore = await failGameWrites(page);
   try {
      return await action(restore);
   } finally {
      await restore();
   }
}
