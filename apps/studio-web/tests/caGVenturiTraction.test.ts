import {mkdirSync,writeFileSync,readFileSync} from "node:fs";
import {dirname,resolve} from "node:path";
import {it,expect} from "vitest";
import {generateOpenFoamCaseBundle} from "@g3d/exporter-cfd";
import type {OpenFoamCaseSpec,SurfaceTractionHistory,SurfaceTractionDynamicSettings,Vec3} from "@g3d/core-contracts";
import {auditTractionImpulse} from "../../../packages/solver-fea/src/tractionImpulse";
import {prepareSurfaceTractionDynamic} from "../../../packages/solver-fea/src/surfaceTractionDynamic";
it("exports optional actual phase-change pressure source, no inferred external pressure",()=>{
 const root=process.env.CA_G_VENTURI_TRACTION;
 const spec:OpenFoamCaseSpec={caseName:"bubbly_pressure_history",domainMode:"cavitation_venturi",solver:"interPhaseChangeFoam",turbulence:"kOmegaSST",fluidDensityKgM3:997,kinematicViscosityM2s:1.004e-6,inletVelocityMs:[13.7*(.01667/.05)**2,0,0],cavitationVenturi:{regime:"bubbly",sectionCells:4,radialCells:2,axialCells:96,durationS:.04,maxDtS:.000025,vapourPressurePa:2339,pressureHistoryIntervalS:.001}};
 const b=generateOpenFoamCaseBundle(spec);const f=b.files.find(x=>x.path==="system/controlDict")!;
 expect(f.content).toContain("pRef 40000");expect(f.content).toContain("physicalWallForce");
 expect(()=>generateOpenFoamCaseBundle({...spec,cavitationVenturi:{...spec.cavitationVenturi!,pressureHistoryIntervalS:.007}})).toThrow();
 if(root)for(const item of b.files){const p=resolve(root,item.path);mkdirSync(dirname(p),{recursive:true});writeFileSync(p,item.content);}
});
it.skipIf(!process.env.CA_G_VENTURI_TRACTION_PACKET)("actual simultaneous pressure on conforming annular shell, signed impulse and FEA setup",()=>{
 const root=process.env.CA_G_VENTURI_TRACTION!;const h=JSON.parse(readFileSync(process.env.CA_G_VENTURI_TRACTION_PACKET!,"utf8")) as SurfaceTractionHistory;
 expect(h.base.loadBasis).toBe("PRESSURE_ONLY");expect(h.frames.length).toBe(33);expect(h.base.fullPatchReviewed).toBe(false);
 // Explicit reviewed synthetic structural counterpart of the archived CFD wall. No actual plant geometry/support inferred.
 h.base.fullPatchReviewed=true;h.base.targetMeshId="IDEAL_1MM_SHELL:"+h.base.sourceMeshId;
 const byId=new Map(h.base.sourceVertices.map(v=>[v.id,v.positionM]));
 h.base.targetNodes=h.base.targetNodes.map(node=>{const p=byId.get(node.sourceVertexId)!,R=Math.hypot(p[1],p[2]),scale=1+.0005/R;return {...node,positionM:[p[0],p[1]*scale,p[2]*scale] as Vec3};});h.base.maxOffsetM=.0005;
 const audit=auditTractionImpulse(h);expect(audit.maxForceResidualRelative).toBeLessThan(1e-10);expect(audit.maxMomentResidualRelative).toBeLessThan(1e-10);expect(audit.maxVirtualWorkResidualRelative).toBeLessThan(1e-10);
 const min=Math.min(...h.base.targetNodes.map(n=>n.positionM[0])),fixedNodeIds=h.base.targetNodes.filter(n=>Math.abs(n.positionM[0]-min)<1e-9).map(n=>n.id);
 const tip=h.base.targetNodes.filter(n=>n.positionM[0]>.02&&n.positionM[0]<.06&&n.positionM[1]>0).sort((a,b)=>b.positionM[1]-a.positionM[1]);expect(tip.length).toBeGreaterThan(1);
 const settings:SurfaceTractionDynamicSettings={shell:{reviewConfirmed:true,modelEvidenceRef:"Synthetic 1 mm steel shell, explicit inlet clamp, actual relative-outlet pressure on CFD wall; not measured plant structural data",thicknessM:.001,youngsModulusPa:200e9,poissonsRatio:.3,densityKgM3:7850,fixedNodeIds},reviewConfirmed:true,rayleighAlphaPerS:0,rayleighBetaS:0,dampingEvidenceRef:"Undamped numerical comparison only",substeps:1,gaugeNodeIds:[tip[0].id,tip.at(-1)!.id],initialState:"STATIC_EQUILIBRIUM_FIRST_SAMPLE"};
 const result=prepareSurfaceTractionDynamic(h,settings);
 for(const [name,v] of [["actual-venturi-reviewed-history.json",h],["actual-venturi-impulse.json",audit],["actual-venturi-shell-config.json",result.config],["actual-venturi-shell-settings.json",settings]] as const)writeFileSync(resolve(root,name),JSON.stringify(v));
});
