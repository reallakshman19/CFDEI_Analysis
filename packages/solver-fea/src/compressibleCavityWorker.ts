import {solveCompressibleCavityControl} from "./compressibleCavityFvm";
import type {CompressibleCavityControlSpec} from "@g3d/core-contracts";
self.onmessage=(e:MessageEvent<CompressibleCavityControlSpec>)=>{
 try{self.postMessage({result:solveCompressibleCavityControl(e.data)});}
 catch(err){self.postMessage({error:String(err)});}
};
