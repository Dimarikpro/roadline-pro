"use strict";

(function(root, factory){
  if(typeof module === "object" && module.exports) module.exports = factory;
  else root.RoadlineDriverDatabase = factory;
})(globalThis, function createDatabase(keys){
  const slots = [keys.primary, keys.backup];
  const storeName = "records";

  function open(){
    return new Promise((resolve, reject) => {
      if(!globalThis.indexedDB) throw new DOMException("IndexedDB unavailable", "NotSupportedError");
      const request = globalThis.indexedDB.open(keys.primary, 1);
      request.onupgradeneeded = () => request.result.createObjectStore(storeName);
      let blocked = false;
      request.onblocked = () => {
        blocked = true;
        reject(new DOMException("Upgrade blocked", "InvalidStateError"));
      };
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        if(blocked) request.result.close();
        else resolve(request.result);
      };
    });
  }

  // Read both slots in one snapshot. For a write, compare and update in the
  // same readwrite transaction; do all asynchronous hashing before opening it.
  async function transact(mode, apply){
    const db = await open();
    try{
      return await new Promise((resolve, reject) => {
        const tx = db.transaction(storeName, mode);
        const store = tx.objectStore(storeName);
        const reads = slots.map(key => store.openCursor(key));
        let result, failure;
        tx.oncomplete = () => resolve(result);
        tx.onabort = () => reject(failure ?? tx.error ?? new Error("Transaction aborted"));
        reads[1].onsuccess = () => {
          try{
            const pair = reads.map(({result:cursor}) => {
              if(!cursor) return null;
              if(typeof cursor.value !== "string") throw new DOMException("Expected a serialized slot", "DataError");
              return cursor.value;
            });
            result = apply(store, pair);
          }catch(error){
            failure = error;
            tx.abort();
          }
        };
      });
    }finally{ db.close(); }
  }

  return {
    readPair:() => transact("readonly", (_store, pair) => pair),
    replace:(expected, next, guard) => transact("readwrite", (store, current) => {
      if(current.some((raw, i) => raw !== expected[i])) return false;
      guard();
      // Submit backup first. Failure of either request aborts the entire transaction.
      for(const i of [1, 0]){
        if(current[i] === next[i]) continue;
        if(next[i] === null) store.delete(slots[i]);
        else store.put(next[i], slots[i]);
      }
      return true;
    })
  };
});
