import type {OpenFoamCaseSpec, Vec3} from "@g3d/core-contracts";
import {foamHeader} from "./openFoamSystemDicts";
import {openFoamPatchNames} from "./openFoamPatchNames";
/** Multi-block O-grid with central square and four annular sectors; exact circular cross section
 * and longitudinal arcs. No cut/poly cells; explicit parametric elbow only. */
export function bodyFittedElbowBlockMesh(spec:OpenFoamCaseSpec){
 if(spec.domainMode!=="internal_pipe_bend"||spec.internalMeshMethod!=="body_fitted_elbow")throw Error("Explicit parametric elbow body-fit mode required");
 const D=(spec.pipeIdMm??NaN)/1000,ratio=spec.bendRadiusRatio??NaN,section=spec.bodyFitSectionCells??NaN,radial=spec.bodyFitRadialCells??NaN,axial=spec.baseCellCountX??NaN;
 if(!Number.isFinite(D)||D<.025||!Number.isFinite(ratio)||ratio<1||ratio>4||!Number.isInteger(section)||section<4||section>32||!Number.isInteger(radial)||radial<2||radial>24||!Number.isInteger(axial)||axial<24||axial>200)throw Error("Explicit bounded diameter, bend radius and body-fit mesh controls required");
 const r=D/2,R=ratio*D,up=3*D,down=4*D,total=up+Math.PI/2*R+down;
 type Station={center:Vec3;angle:number;bend?:number};
 function bend(theta:number):Station{return {center:[R*Math.sin(theta),R*(1-Math.cos(theta)),0],angle:theta,bend:theta};}
 const stations:Station[]=[{center:[-up,0,0],angle:0},...Array.from({length:5},(_,i)=>bend(i*Math.PI/8)),{center:[R,R+down,0],angle:Math.PI/2}];
 const angle=(j:number)=>Math.PI/4+j*Math.PI/2;
 const pos=(s:Station,phi:number,rad:number):Vec3=>[s.center[0]-Math.sin(s.angle)*rad*Math.cos(phi),s.center[1]+Math.cos(s.angle)*rad*Math.cos(phi),rad*Math.sin(phi)];
 const v=(s:Station,j:number)=>pos(s,angle(j%4),j<4?.45*r:r);
 const fmt=(p:Vec3)=>`(${p.map(x=>Math.abs(x)<1e-14?"0":x.toPrecision(14)).join(" ")})`;
 const vertex=(ring:number,index:number)=>ring*8+index;
 const vertices=stations.flatMap(s=>Array.from({length:8},(_,j)=>fmt(v(s,j))));
 const blocks:string[]=[],edges:string[]=[],inlet:string[]=[],outlet:string[]=[],wall:string[]=[];let cells=0;
 const face=(q:number[])=>`(${q.join(" ")})`;
 const regions=[[0,1,2,3],...Array.from({length:4},(_,i)=>[i,4+i,4+(i+1)%4,(i+1)%4])];
 for(let s=0;s<stations.length;s++)for(let i=0;i<4;i++)edges.push(`arc ${vertex(s,4+i)} ${vertex(s,4+(i+1)%4)} ${fmt(pos(stations[s],angle(i)+Math.PI/4,r))}`);
 for(let s=0;s<stations.length-1;s++){
  const a=stations[s],b=stations[s+1],curve=a.bend!==undefined&&b.bend!==undefined,len=curve?R*Math.abs(b.angle-a.angle):Math.hypot(...b.center.map((x,i)=>x-a.center[i])),nz=Math.max(2,Math.round(axial*len/total));
  if(curve)for(let j=0;j<8;j++)edges.push(`arc ${vertex(s,j)} ${vertex(s+1,j)} ${fmt(v(bend((a.angle+b.angle)/2),j))}`);
  regions.forEach((q,i)=>{
   const lo=q.map(j=>vertex(s,j)),hi=q.map(j=>vertex(s+1,j)),nx=i===0?section:radial,ny=section;cells+=nx*ny*nz;blocks.push(`hex ${face([...lo,...hi])} (${nx} ${ny} ${nz}) simpleGrading (1 1 1)`);
   if(s===0)inlet.push(face([lo[0],lo[3],lo[2],lo[1]]));if(s===stations.length-2)outlet.push(face(hi));if(i>0)wall.push(face([lo[1],lo[2],hi[2],hi[1]]));
  });
 }
 const p=openFoamPatchNames(true);return {content:`${foamHeader("dictionary","system","blockMeshDict")}\nscale 1;\nvertices\n(\n${vertices.join("\n")}\n);\nblocks\n(\n${blocks.join("\n")}\n);\nedges\n(\n${edges.join("\n")}\n);\nboundary\n(\n${p.inlet} { type patch; faces (${inlet.join(" ")}); }\n${p.outlet} { type patch; faces (${outlet.join(" ")}); }\n${p.wall} { type wall; faces (${wall.join(" ")}); }\n);\n`,cells,analyticalVolumeM3:Math.PI*r*r*total};
}
