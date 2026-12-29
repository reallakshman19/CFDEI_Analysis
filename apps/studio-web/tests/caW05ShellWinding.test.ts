import {describe,it,expect} from "vitest";
import {orientQuadSkin} from "../../../packages/mesher-gmsh/src/orientQuadSkin";
import {compactQuadMeshAndBuildPayload} from "../../../packages/mesher-gmsh/src/quadShellMesh";
const coords=new Float64Array([0,0,0,1,0,0,1,1,0,0,1,0,0,0,1,1,0,1,1,1,1,0,1,1]);
const left=[0,3,7,4],right=[1,5,6,2],faces=[...left,...right,0,4,5,1,3,7,6,2,0,1,2,3,4,5,6,7];
describe("W05 shell orientation verified against physical CAD witness",()=>{
 it("reorients mirrored opposite shell faces and their integration groups",()=>{const mesh=compactQuadMeshAndBuildPayload(coords,faces,[{tag:1,name:"left",quads:left,witness:{quads:left,point:[0,.5,.5],normal:[-1,0,0]}},{tag:2,name:"right",quads:right,witness:{quads:right,point:[1,.5,.5],normal:[1,0,0]}}],.01);expect(mesh.physicalGroups[0].averageNormal).toEqual([-1,0,0]);expect(mesh.physicalGroups[1].averageNormal).toEqual([1,0,0]);});
 it("rejects conflicting physical witnesses rather than flipping isolated elements",()=>{expect(()=>orientQuadSkin(coords,faces,[{quads:left,point:[0,.5,.5],normal:[-1,0,0]},{quads:right,point:[1,.5,.5],normal:[-1,0,0]}])).toThrow(/disagree/);});
});

