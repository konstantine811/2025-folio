import { useEffect, useMemo, useRef } from "react";

// During development React can clean up effects and immediately reuse the
// same objects. WebGPU still samples their textures in the next submission.
export function useRoomResource(resource:{dispose():void}) {
  const pending=useRef(new WeakSet<object>());
  useEffect(()=>{
    const retired=pending.current;
    retired.delete(resource);
    return ()=>{
      retired.add(resource);
      queueMicrotask(()=>{
        if(retired.delete(resource)) resource.dispose();
      });
    };
  },[resource]);
}

const users=new WeakMap<object,number>();
/** One resource per key for any number of components. The last to leave frees
 * its video memory, and three uploads it again on the next visit. */
export function useSharedResource<K extends object,T extends { dispose():void }>(store:WeakMap<K,T>,key:K,make:(key:K)=>T) {
  const resource=useMemo(()=>{
    const known=store.get(key) ?? make(key);
    store.set(key,known);
    return known;
  },[store,key,make]);
  useEffect(()=>{
    users.set(resource,(users.get(resource) ?? 0)+1);
    return ()=>{
      users.set(resource,users.get(resource)!-1);
      queueMicrotask(()=>{ if(!users.get(resource)) resource.dispose(); });
    };
  },[resource]);
  return resource;
}
