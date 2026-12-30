import {it,expect} from "vitest";
import {mkdirSync,writeFileSync,readFileSync} from "node:fs";
import {resolve,dirname} from "node:path";
import {generateOpenFoamCaseBundle} from "@g3d/exporter-cfd";
import type {SurfaceTractionHistory,SurfaceTractionDynamicSettings,SurfaceTractionSource,Vec3,SurfaceTractionDynamicResult,DynamicGaugeFatigueSettings,OpenFoamCaseSpec} from "@g3d/core-contracts";
import {prepareSurfaceTractionDynamic} from "../../../packages/solver-fea/src/surfaceTractionDynamic";
import {compareTractionSampling} from "../../../packages/solver-fea/src/tractionSampling";
import {evaluateDynamicGaugeFatigue} from "../../../packages/solver-fea/src/dynamicGaugeFatigue";
import {prepareDynamicShellModal} from "../../../packages/solver-fea/src/dynamicShellModal";
function fixture(){
 // 80mm strip, clamp at x=0 and 4mm; exact 0.4t and 1.0t gauge after ideal clamp, planar +Z.
 const xs=[0,.004,.0056,.008,.012,.02,.04,.06,.08],t=.004,w=.02;
 const vs=xs.flatMap((x,i)=>[0,w/2,w].map((y,j)=>({id:"n"+(i*3+j),positionM:[x,y,0] as Vec3})));
 const faces=Array.from({length:(xs.length-1)*2},(_,i)=>{const j=Math.floor(i/2),k=i%2,n=j*3+k;return {id:"f"+i,vertices:[n,n+3,n+4,n+1].map(q=>"n"+q) as [string,string,string,string],centroidM:[(xs[j]+xs[j+1])/2,(k+.5)*w/2,0] as Vec3,forceN:[0,0,0] as Vec3}});
 const b:SurfaceTractionSource={sourceId:"dynamic-ideal-weldline",sourceMeshId:"planar-0.4t-1t",targetMeshId:"planar-0.4t-1t",frameId:"global XYZ SI",patchId:"all planar faces",evidenceRef:"synthetic ideal clamp; explicit force history",timeS:0,loadBasis:"TOTAL_TRACTION",pressureBasis:"synthetic signed mechanical force",fullPatchReviewed:true,expectedFaceCount:faces.length,maxOffsetM:0,momentOriginM:[0,0,0],sourceVertices:vs,sourceFaces:faces,targetNodes:vs.map(n=>({...n,sourceVertexId:n.id})),targetFaces:faces.map(f=>({sourceFaceId:f.id,nodes:f.vertices})),referenceForceN:[0,0,0],referenceMomentNm:[0,0,0]};
 // Slow signed load, Hann-free full record; include nested reversals, zero initial load.
 const frames=Array.from({length:33},(_,i)=>{const F=1000*Math.sin(i*Math.PI/8);return {sourceId:"sample-"+i,timeS:i*.0005,faceForcesN:faces.map((_,j)=>[j>=faces.length-2?F/2:0,0,0] as Vec3),referenceForceN:[F,0,0] as Vec3,referenceMomentNm:[0,0,-w/2*F] as Vec3}});
 const h:SurfaceTractionHistory={base:b,historyEvidenceRef:"synthetic ideal weld-line 2-cycle signed axial load",frames};
 const s:SurfaceTractionDynamicSettings={shell:{reviewConfirmed:true,modelEvidenceRef:"synthetic planar 80×20×4 mm strip; fixed first two rows",thicknessM:t,youngsModulusPa:200e9,poissonsRatio:0,densityKgM3:7850,fixedNodeIds:["n0","n1","n2","n3","n4","n5"]},reviewConfirmed:true,rayleighAlphaPerS:20,rayleighBetaS:1e-6,dampingEvidenceRef:"illustrative coefficients",substeps:4,gaugeNodeIds:["n7","n10"],initialState:"STATIC_EQUILIBRIUM_FIRST_SAMPLE"};
 const gauge:DynamicGaugeFatigueSettings={gaugeNodeIds:["n7","n10"],toePositionM:[.004,.01,0],pathDirection:[1,0,0],surface:"TOP",referenceRangeMpa:100,referenceCycles:100000,slope:3,curveSourceId:"synthetic single-slope; no code class",weldEvidenceRef:"synthetic ideal clamp line x=.004m",reviewConfirmed:true};
 return {h,s,gauge};
}
it("reports 3 retained sampling rates; rejects missing fields or unreviewed input",()=>{
 const {h}=fixture(),r=compareTractionSampling(h);expect(r.comparisons.map(x=>x.samples)).toEqual([33,17,9]);expect(r.comparisons[0].faceVectorRmsDifferencePct).toBe(0);expect(r.comparisons[2].faceVectorRmsDifferencePct).toBeGreaterThan(r.comparisons[1].faceVectorRmsDifferencePct);expect(r.status).toBe("HOLD_SOURCE_BANDWIDTH");
 const bad=structuredClone(h);bad.frames[2].faceForcesN.pop();expect(()=>compareTractionSampling(bad)).toThrow();
});
it("retains signed stresses, exact two physical gauges and one observed history; rejects curved projection",()=>{
 const {h,s,gauge}=fixture(),r:SurfaceTractionDynamicResult={method:"DIRECT_MITC4_NEWMARK_RAYLEIGH",status:"HOLD_DYNAMIC_WELD_FATIGUE_QUALIFICATION",history:h,settings:{...s,substeps:1},sourceDtS:.0005,sourceConservation:[],limitations:[],points:h.frames.map((f,i)=>{const v=1e6*100*Math.sin(i*Math.PI/8);return {time_from_first_s:f.timeS,max_displacement_m:0,gauge_u_m:[[0,0,0],[0,0,0]],gauge_top_pa:[[v,0,0],[v,0,0]],gauge_bottom_pa:[[v,0,0],[v,0,0]],relative_equation_residual:0}})};
 const d=evaluateDynamicGaugeFatigue(r,gauge);
 expect(d.gaugeDistancesM[0]).toBeCloseTo(.0016,12);expect(d.gaugeDistancesM[1]).toBeCloseTo(.004,12);expect(d.fatigue.blockResults[0].cycles).toBeCloseTo(2.5,9);expect(d.fatigue.totalDamage).toBeCloseTo((1.5*8+1)/100000,12);
 const wrong=structuredClone(r);wrong.history.base.targetNodes[0].positionM[2]=.001;expect(()=>evaluateDynamicGaugeFatigue(wrong,gauge)).toThrow(/planar/);expect(()=>evaluateDynamicGaugeFatigue(r,{...gauge,reviewConfirmed:false})).toThrow();
});
it("exports bounded actual-source, modal and ideal weld-line controls",()=>{
 const root=process.env.CA_E_OUTPUT;if(!root)return;
 const {h,s,gauge}=fixture();const dir=resolve(root,"weldline");mkdirSync(dir,{recursive:true});const save=(dir:string,name:string,data:unknown)=>writeFileSync(resolve(dir,name),JSON.stringify(data));
 save(dir,"history.json",h);save(dir,"settings.json",s);save(dir,"gauge-settings.json",gauge);save(dir,"config.json",prepareSurfaceTractionDynamic(h,s).config);save(dir,"modal.json",prepareDynamicShellModal(h,s));
 // Same physical O-grid source as CA-D, denser real write cadence, no new simulated interpolation.
 const spec:OpenFoamCaseSpec={caseName:"transient_bodyfit_rans",domainMode:"internal_pipe_bend",internalMeshMethod:"body_fitted_elbow",pipeIdMm:40,bendRadiusRatio:1.5,solver:"pimpleFoam",turbulence:"kOmegaSST",inletVelocityMs:[.3,0,0],kinematicViscosityM2s:1e-6,fluidDensityKgM3:1000,baseCellCountX:54,bodyFitSectionCells:8,bodyFitRadialCells:4,boundaryLayerCount:0,maxIterations:128,recordPhysicalBoundaryForces:true,forceTimeStepS:.0005,forceFieldWriteIntervalSteps:4};
 const bundle=generateOpenFoamCaseBundle(spec);for(const f of bundle.files){const p=resolve(root,spec.caseName,f.path);mkdirSync(dirname(p),{recursive:true});writeFileSync(p,f.content)}save(resolve(root,spec.caseName),"case-input.json",spec);
 const source=process.env.CA_E_SOURCE;if(source){
  const actual=JSON.parse(readFileSync(source,"utf8")) as SurfaceTractionHistory;
  actual.frames=actual.frames.filter(f=>f.timeS>=.008-1e-12);actual.base.fullPatchReviewed=true;expect(actual.frames.length).toBe(process.env.CA_F_FINE_WINDOW?129:29);
  save(root,"sampling.json",compareTractionSampling(actual));save(root,"sampling-history.json",actual);
  const R=.06,offset=.0005,pmap=new Map(actual.base.sourceVertices.map(p=>[p.id,p.positionM])),minX=Math.min(...actual.base.sourceVertices.map(p=>p.positionM[0]));
  actual.base.targetNodes=actual.base.targetNodes.map(n=>{const p=pmap.get(n.sourceVertexId)!,[x,y]=p;let ctr:Vec3;
   if(x<=1e-10)ctr=[x,0,0];else if(y>=R-1e-10)ctr=[R,y,0];else{const a=Math.atan2(x,R-y);ctr=[R*Math.sin(a),R*(1-Math.cos(a)),0]}
   const rr=p.map((w,i)=>w-ctr[i]),len=Math.hypot(...rr);expect(Math.abs(len-.02)).toBeLessThan(.0002);
   return {...n,positionM:p.map((w,i)=>w+offset*rr[i]/len) as Vec3}});
  actual.base.targetMeshId="SYNTHETIC_MIDSURFACE_1mm:"+actual.base.sourceMeshId;actual.base.maxOffsetM=offset;
  const fixedNodeIds=actual.base.targetNodes.filter(n=>Math.abs(pmap.get(n.sourceVertexId)![0]-minX)<1e-10).map(n=>n.id);
  const gauges=actual.base.targetNodes.filter(n=>n.positionM[0]>=minX+.015&&n.positionM[0]<=minX+.035&&n.positionM[2]>.018).sort((a,b)=>a.positionM[0]-b.positionM[0]);
  expect(fixedNodeIds.length).toBe(32);expect(gauges.length).toBeGreaterThan(1);
  const settings:SurfaceTractionDynamicSettings={...s,shell:{...s.shell,modelEvidenceRef:"Synthetic 1mm shell with actual denser source, exact inlet clamp; no added fluid mass",thicknessM:.001,poissonsRatio:.3,fixedNodeIds},gaugeNodeIds:[gauges[0].id,gauges[gauges.length-1].id],substeps:1};
  save(root,"actual-shell-history.json",actual);save(root,"actual-shell-settings.json",settings);save(root,"actual-shell-config.json",prepareSurfaceTractionDynamic(actual,settings).config);
 }
});
