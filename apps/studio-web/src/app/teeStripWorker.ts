import type {StripJob} from "@g3d/core-contracts";
import {recoverStrip} from "@g3d/solver-fea";

self.onmessage=(e:MessageEvent<StripJob>)=>{
 try{self.postMessage({result:recoverStrip(e.data)});}
 catch(error){self.postMessage({error:String(error)});}
};
