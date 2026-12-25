import { useEffect, useRef } from "react";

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
