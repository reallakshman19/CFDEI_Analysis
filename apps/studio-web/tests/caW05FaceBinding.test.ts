import {describe,it,expect} from "vitest";
import {analysisFaceRef} from "../src/ui/analysisFaceRef";
import {computeMeshInputSignature} from "../src/ui/studioHelpers";
import {matchBoundaryFaceByGeometry,parseFaceHint} from "../../../packages/mesher-gmsh/src/faceGeoMatch";
import {resolveBoundaryFaceTagsForHint} from "../../../packages/mesher-gmsh/src/meshFields";
import type {GmshApi} from "../../../packages/mesher-gmsh/src/gmshRuntime";
import type {Generic3dDocument,FeaStudySpec} from "@g3d/core-contracts";
const gmsh=(ambiguous=false)=>({model:{getBoundingBox:()=>({xmin:0,ymin:0,zmin:0,xmax:1,ymax:1,zmax:1}),mesh:{getNodes:()=>({nodeTags:[1,2,3,4,5,6],coord:[0,0,0,1,0,0,0,1,0,0,0,ambiguous?0:0.001,1,0,ambiguous?0:0.001,0,1,ambiguous?0:0.001]}),getElements:(_d:number,t:number)=>({elementTypes:[2],nodeTags:[t===1?[1,2,3]:[4,5,6]]})}}}) as unknown as GmshApi;
const ref=analysisFaceRef({nodeId:"box",faceId:8547586,worldPoint:[.25,.25,0],worldNormal:[0,0,1]});
describe("W05 actual CAD face witness contract",()=>{
 it("persisted display ID differs from Gmsh tag yet binds by physical witness",()=>{const h=parseFaceHint(ref.signature!);expect(h.cleanName).toBe("box:face_8547586");expect(resolveBoundaryFaceTagsForHint(gmsh(),ref.entityId,ref.signature,new Map([[ref.entityId,new Set([2])]]),new Set([1,2])).surfaceTags).toEqual([1]);});
 it("refuses equally plausible, distant, or incompatible witnesses",()=>{expect(matchBoundaryFaceByGeometry(gmsh(true),new Set([1,2]),[.25,.25,0],[0,0,1])).toBeNull();expect(matchBoundaryFaceByGeometry(gmsh(),new Set([1,2]),[.25,.25,.2],[0,0,1])).toBeNull();expect(matchBoundaryFaceByGeometry(gmsh(),new Set([1,2]),[.25,.25,0],[1,0,0])).toBeNull();expect(()=>resolveBoundaryFaceTagsForHint(gmsh(true),ref.entityId,ref.signature,null,new Set([1,2]))).toThrow(/uniquely/);});
 it("invalidates cached mesh after face target changes",()=>{const doc={rootNodeIds:["box"],nodes:{box:{id:"box"}}} as unknown as Generic3dDocument;const study={targetNodeIds:["box"],meshSettings:{},constraints:[],loads:[]} as unknown as FeaStudySpec;expect(computeMeshInputSignature(doc,study)).not.toBe(computeMeshInputSignature(doc,{...study,constraints:[{id:"a",kind:"fixed",targets:[ref]}]}));});
});

