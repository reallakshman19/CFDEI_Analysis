import {monitored} from "./phaseMonitors";
import type {OpenFoamCaseSpec} from "@g3d/core-contracts";
import {generateOpenFoamCaseBundle,packOpenFoamCaseToTar} from "@g3d/exporter-cfd";

export function exportFlow(spec:OpenFoamCaseSpec,receipt:object){
 const bundle=monitored(spec);
 const descriptor={...receipt,spec,cellEstimate:bundle.cellEstimate};
 bundle.files.push({path:"installed-boundaries.json",content:JSON.stringify(descriptor,null,2)});
 const bytes=packOpenFoamCaseToTar(bundle);
 const url=URL.createObjectURL(new Blob([new Uint8Array(bytes)],{type:"application/x-tar"}));
 const a=document.createElement("a");a.href=url;a.download=spec.caseName+".tar";a.click();
 setTimeout(()=>URL.revokeObjectURL(url),10000);
 return bundle.cellEstimate;
}

export async function compareMesh(spec:OpenFoamCaseSpec,expected:string){
 const mesh=generateOpenFoamCaseBundle(spec).files.find(f=>f.path==="system/blockMeshDict");
 if(!mesh)throw Error("Missing block mesh");
 const bytes=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(mesh.content));
 const id=Array.from(new Uint8Array(bytes),v=>v.toString(16).padStart(2,"0")).join("");
 if(id!==expected)throw Error("The recorded blockMeshDict differs from this export. Check geometry, divisions and source.");
 return id;
}
