import type { NonlinearPipeStressSpec,Vec3 } from "@g3d/core-contracts";
const positive=(v:number)=>Number.isFinite(v)&&v>0;
const nn=(v:number)=>Number.isFinite(v)&&v>=0;
const vec=(v:Vec3)=>Array.isArray(v)&&v.length===3&&v.every(Number.isFinite);
const dir=(v:Vec3)=>vec(v)&&Math.hypot(...v)>1e-10;
export function validatePipeStressInput(s:NonlinearPipeStressSpec):void{
 if(s.sourceBasis&&!s.sourceBasis.reviewed)throw Error("Pipe stress transfer HELD: review explicit structural inputs and restraints before screening.");
 const n=s.nodesM.length,f=s.cyclicFactorF??1;
 const fail=(m:string):never=>{throw Error(m);};
 if(n<2||!s.elements.length||s.nodesM.some(v=>!vec(v))||![s.youngsModulusPa,s.metalDensityKgM3,s.allowableScPa,s.allowableShPa].every(positive)||!Number.isFinite(s.poissonsRatio)||s.poissonsRatio<=-1||s.poissonsRatio>=.5||!Number.isFinite(s.thermalAlphaPerK)||!Number.isFinite(f)||f<.1||f>1.2||(s.numModes!==undefined&&(!Number.isInteger(s.numModes)||s.numModes<1))||(s.seismicAccelG!==undefined&&!vec(s.seismicAccelG))||s.extraThermalScaleCases?.some(v=>!Number.isFinite(v)))fail("Invalid pipe-stress material, allowable, coordinate or load case.");
 const idx=(i:number)=>Number.isInteger(i)&&i>=0&&i<n;
 const ids=new Set<string>(),anchors=new Set<number>(),graph:number[][]=Array.from({length:n},()=>[]);
 for(const e of s.elements){
   const a=e.startNode,b=e.endNode,corr=e.corrosionAllowanceMm??0;
   if(!e.id.trim()||ids.has(e.id)||!idx(a)||!idx(b)||a===b||!positive(e.outerDiameterMm)||!positive(e.wallThicknessMm)||2*e.wallThicknessMm>=e.outerDiameterMm||!nn(corr)||corr>=e.wallThicknessMm||!nn(e.pressurePa)||!Number.isFinite(e.deltaTempC)||!nn(e.fluidDensityKgM3)||!nn(e.insulationMassKgM??0)||(e.componentDryMassKg!==undefined&&!nn(e.componentDryMassKg))||(e.metalDensityKgM3!==undefined&&!positive(e.metalDensityKgM3))||(e.bendRadiusM!==undefined&&!positive(e.bendRadiusM))||(e.padThicknessMm!==undefined&&!nn(e.padThicknessMm))||(e.branchOdMm!==undefined&&!positive(e.branchOdMm))||(e.branchWallMm!==undefined&&!positive(e.branchWallMm))||(e.branchOdMm!==undefined&&e.branchWallMm!==undefined&&2*e.branchWallMm>=e.branchOdMm)||!["straight","welding_elbow","unreinforced_tee","reinforced_tee","forged_tee","weldolet"].includes(e.fittingKind))fail(`Invalid pipe stress element ${e.id}`);
   const hd=e.fittingHeaderOdMm,ht=e.fittingHeaderWallMm;
   if((hd!==undefined||ht!==undefined)&&(hd===undefined||ht===undefined||!positive(hd)||!positive(ht)||2*ht>=hd||e.branchOdMm===undefined||e.branchWallMm===undefined||e.branchOdMm>hd||!["unreinforced_tee","reinforced_tee","forged_tee","weldolet"].includes(e.fittingKind)))fail(`Invalid fitting header/branch geometry ${e.id}`);
   ids.add(e.id);if(e.fittingKind==="welding_elbow"&&(e.bendRadiusM===undefined||!positive(e.bendRadiusM)))fail(`Elbow ${e.id} requires bend radius.`);
   if(Math.hypot(...s.nodesM[a].map((v,k)=>v-s.nodesM[b][k]))<=1e-6)fail(`Coincident pipe endpoints ${e.id}`);
   graph[a].push(b);graph[b].push(a);
 }
 const slaveNodes=new Set<number>();
 for(const e of s.rigidLinks??[]){
   if(!e.id||ids.has(e.id)||!idx(e.masterNode)||!idx(e.slaveNode)||e.masterNode===e.slaveNode||slaveNodes.has(e.slaveNode)||Math.hypot(...s.nodesM[e.masterNode].map((v,k)=>v-s.nodesM[e.slaveNode][k]))<=1e-8)fail("Invalid or duplicate rigid pipe offset.");
   ids.add(e.id);slaveNodes.add(e.slaveNode);graph[e.masterNode].push(e.slaveNode);graph[e.slaveNode].push(e.masterNode);
 }
 if((s.rigidLinks??[]).some(x=>slaveNodes.has(x.masterNode)))fail("Chained or cyclic rigid pipe offsets not qualified.");
 for(const x of s.supports){
  if(!idx(x.nodeIndex)||slaveNodes.has(x.nodeIndex))fail("Invalid pipe stress support/index or support on rigid slave; bind at the physical master.");
  switch(x.kind){
   case "anchor":anchors.add(x.nodeIndex);break;
   case "rest_y":if(!nn(x.gapM)||!nn(x.frictionMu)||(x.stiffnessNm!==undefined&&!positive(x.stiffnessNm)))fail("Invalid rest support.");break;
   case "guide_gap":if(!dir(x.direction)||!nn(x.gapM)||(x.stiffnessNm!==undefined&&!positive(x.stiffnessNm)))fail("Invalid guide support.");break;
   case "limit_stop":if(!dir(x.direction)||!nn(x.posGapM)||(x.negGapM!==undefined&&!nn(x.negGapM))||(x.stiffnessNm!==undefined&&!positive(x.stiffnessNm)))fail("Invalid limit stop.");break;
   case "spring_hanger":if(!nn(x.coldLoadN)||!positive(x.springRateNm))fail("Invalid spring hanger.");break;
   default:fail("Unknown support kind.");
  }
 }
 const seen=new Set<number>();for(let i=0;i<n;i++){if(seen.has(i))continue;let has=false;const q=[i];seen.add(i);for(let k=0;k<q.length;k++){const a=q[k];has||=anchors.has(a);for(const b of graph[a])if(!seen.has(b)){seen.add(b);q.push(b);}}if(!has||!graph[i].length)fail("Each connected pipe system requires an explicit anchor and connected elements.");}
 for(const f of s.occasionalForces??[])if(!idx(f.nodeIndex)||!vec(f.forceN))fail("Invalid occasional force/index.");
}
