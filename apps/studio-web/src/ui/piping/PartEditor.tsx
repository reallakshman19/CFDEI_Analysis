import {gapResponse} from "./studyProjection";
import {useState} from "react";
import {plus,times,minus,pipeFrame,type AsmeFlangeClass,type PipingNetworkSpec as Net,type PipingNodeSpec as Node,type InstalledPart,type InstalledLayout,type Vec3} from "@g3d/core-contracts";
import {matchCatalogNps} from "./pipingSpecCatalog";
import {suggestCatalogPart} from "./topoFixEngine";

const directions:Record<string,Vec3>={"+X":[1,0,0],"-X":[-1,0,0],"+Y":[0,1,0],"-Y":[0,-1,0],"+Z":[0,0,1],"-Z":[0,0,-1]};
const vectorText=(p:Vec3)=>p.map(v=>+v.toFixed(5)).join(", ");
const labelOf=(u?:Vec3)=>Object.keys(directions).find(k=>u&&vectorText(directions[k])===vectorText(u));
const dimensions:Record<string,string>={tee:"Run takeout",elbow:"Bend radius",reducer:"Axial length",valve:"Face to face",flange:"Face thickness"};
type Props={node:Node;layout:InstalledLayout;net?:Net;update:(n:Node,label:string)=>void};

function inferValveStyleFromNode(node: Node): "globe_control" | "gate" | "ball" | "check" {
  const txt = `${node.componentGraphic?.subtype ?? ""} ${node.installed?.reference ?? ""}`.toUpperCase();
  if (/CHECK|NRV/.test(txt)) return "check";
  if (/BALL/.test(txt)) return "ball";
  if (/GATE/.test(txt)) return "gate";
  return "globe_control";
}

function inferElbowTypeFromNode(node: Node): "LR_1_5D" | "SR_1_0D" {
  return /1\.0D|\bSR\b/i.test(`${node.componentGraphic?.subtype ?? ""} ${node.installed?.reference ?? ""}`) ? "SR_1_0D" : "LR_1_5D";
}

function inferClassFromNode(node: Node, net?: Net): AsmeFlangeClass {
  const m = String(node.installed?.reference ?? "").match(/Class\s*(150|300|600|900)/i);
  return (m ? Number(m[1]) : net?.lineClass?.ratingClass ?? 300) as AsmeFlangeClass;
}

const STYLE_TO_SUBTYPE: Record<"globe_control" | "gate" | "ball" | "check", string> = {
  globe_control: "VALVE_CONTROL",
  gate: "VALVE_GATE",
  ball: "VALVE_BALL",
  check: "VALVE_CHECK",
};

export function PartEditor({node,layout,net,update}:Props){
  const f=node.installed,body=layout.bodies.get(node.id),k=node.kind as InstalledPart["kind"];
  const [sizeVal,setSizeVal]=useState(f?.sizeMm!=null?String(f.sizeMm):"");
  const [extraVal,setExtraVal]=useState(k==="tee"?(f?.branchMm!=null?String(f.branchMm):""):(f?.bodyOdMm!=null?String(f.bodyOdMm):""));
  const [refVal,setRefVal]=useState(f?.reference??"");
  const [catalogCls,setCatalogCls]=useState<AsmeFlangeClass>(()=>inferClassFromNode(node,net));
  const [valveStyle,setValveStyle]=useState<"globe_control"|"gate"|"ball"|"check">(()=>inferValveStyleFromNode(node));
  const [elbowType,setElbowType]=useState<"LR_1_5D"|"SR_1_0D">(()=>inferElbowTypeFromNode(node));
  const [travel,test]=useState("");
  const [error,setError]=useState("");
  const axis=(label:string,v?:Vec3,concentric=false)=><label>{label}
    <select aria-label={label} name={label} defaultValue={labelOf(v)??(concentric&&f?"center":"")} required>
      <option value="">Select axis</option>{concentric&&<option value="center">Concentric</option>}
      {Object.keys(directions).map(s=><option key={s}>{s}</option>)}
    </select></label>;
  const number=(label:string,v?:number,zero=false)=><label>{label}
    <input type="number" step="any" name={label} min={zero?0:.000001} defaultValue={v} required/></label>;
  const links=layout.edges.get(node.id)??[];
  const guide=node.supports?.find(s=>s.localGuide);
  const host=(value?:string)=><label>Host span<select aria-label="Host span" name="host" required defaultValue={value??(links.length===1?links[0].id:"")}>
    <option value="">Choose host</option>{links.map(s=><option key={s.id} value={s.id}>{s.label}</option>)}
  </select></label>;
  const form=(fn:(d:FormData)=>void)=>(e:React.FormEvent<HTMLFormElement>)=>{
    e.preventDefault();setError("");
    try{fn(new FormData(e.currentTarget));}catch(err){setError(String(err));}
  };
  const fillFromCatalog=()=>{
    const hostSeg=links[0];
    const pseudoNet:Net=net??{id:"tmp",name:"tmp",nodes:[node],segments:links.length?links:[]};
    const sug=suggestCatalogPart(pseudoNet,node,{ratingClass:catalogCls,valveStyle,elbowType});
    if(!sug){setError("No catalog template for "+k+(hostSeg?" on NPS "+matchCatalogNps(hostSeg.outerDiameterMm,hostSeg.npsLabel):""));return;}
    setSizeVal(String(sug.sizeMm));
    setExtraVal(k==="tee"?String(sug.branchMm??""):String(sug.bodyOdMm??""));
    setRefVal(sug.reference);setError("");
  };
  const installed=layout.centers.get(node.id)!;
  const sbc=node.sbc,tw=node.thermowell;
  return <>
    {error&&<p className="mf-alert" role="alert">{error}</p>}
    {vectorText(installed)!==vectorText(node.positionM)&&<p>Installed XYZ · {vectorText(installed)} m</p>}
    {dimensions[k]&&<details className="mf-part" open={!f}>
      <summary>{f?"Edit":"Dimension"} {k} · {body?body.ports.length+" ports":"marker"}</summary>
      <div className="mf-grid" style={{marginBottom:"6px"}}>
        <label>ASME Class<select aria-label="Part rating class" value={catalogCls} onChange={e=>setCatalogCls(Number(e.target.value) as AsmeFlangeClass)}>
          <option value={150}>150#</option><option value={300}>300#</option><option value={600}>600#</option><option value={900}>900#</option>
        </select></label>
        {k==="valve"&&<label>Valve Type<select aria-label="Catalog valve type" value={valveStyle} onChange={e=>setValveStyle(e.target.value as typeof valveStyle)}>
          <option value="globe_control">Globe / Control</option><option value="gate">Gate</option><option value="ball">Ball</option><option value="check">Check</option>
        </select></label>}
        {k==="elbow"&&<label>Bend Radius<select aria-label="Catalog elbow type" value={elbowType} onChange={e=>setElbowType(e.target.value as typeof elbowType)}>
          <option value="LR_1_5D">1.5D Long</option><option value="SR_1_0D">1.0D Short</option>
        </select></label>}
        <button type="button" onClick={fillFromCatalog}>Fill ASME Catalog</button>
      </div>
      <form onSubmit={form(d=>{
        const sizeMm=Number(sizeVal);
        const part:InstalledPart={kind:k,sizeMm,reference:refVal.trim()};
        if(k==="tee")part.branchMm=Number(extraVal);
        if(k==="flange"||k==="valve")part.bodyOdMm=Number(extraVal);
        if(k==="reducer")part.flatSide=directions[String(d.get("Flat side"))];
        if(!part.reference)throw Error("Provide a source for these dimensions");
        const nextGraphic = k==="valve"
          ? {...node.componentGraphic, subtype: STYLE_TO_SUBTYPE[valveStyle], endPrep: node.componentGraphic?.endPrep ?? "FLANGED"}
          : k==="elbow"
            ? {...node.componentGraphic, subtype: elbowType==="SR_1_0D" ? "ELBOW_SR" : "ELBOW_LR"}
            : node.componentGraphic;
        update({...node,installed:part,componentGraphic:nextGraphic},"Dimension "+k);
      })}>
        <label>{dimensions[k]} · mm<input type="number" step="any" min={0.000001} value={sizeVal} onChange={e=>setSizeVal(e.target.value)} required/></label>
        {k==="tee"&&<label>Branch takeout · mm<input type="number" step="any" min={0.000001} value={extraVal} onChange={e=>setExtraVal(e.target.value)} required/></label>}
        {(k==="flange"||k==="valve")&&<label>Body OD · mm<input type="number" step="any" min={0.000001} value={extraVal} onChange={e=>setExtraVal(e.target.value)} required/></label>}
        {k==="reducer"&&<>{axis("Flat side",f?.flatSide,true)}<p>Offsets downstream installed centers. Route coordinates stay editable.</p></>}
        <label>Dimension source<input name="ref" value={refVal} onChange={e=>setRefVal(e.target.value)} required/></label>
        <button className="mf-primary">Apply dimensions</button>
      </form>
      {f&&<button onClick={()=>update({...node,installed:undefined},"Restore marker")}>Restore marker</button>}
      {body?.ports.map((p,i)=><p key={p.span}>P{i+1} · Ø{p.odMm} mm<br/>{vectorText(p.point)} m</p>)}
      {body?.offset&&<p>Offset · {(1000*Math.hypot(...body.offset)).toFixed(2)} mm</p>}
      {body?.sweep&&<p>Arc · {(body.sweep*body.radiusMm!).toFixed(2)} mm</p>}
    </details>}
    {links.length>0&&<details className="mf-part"><summary>Supports & attachments</summary>
      <form onSubmit={form(d=>{
        const hostSegmentId=String(d.get("host")),line=layout.spans.get(hostSegmentId)!;
        const reference=String(d.get("Local up")),roll=Number(d.get("Guide roll · °"));
        if(!Number.isFinite(roll))throw Error("Check guide angle.");
        const base=pipeFrame(minus(line.b,line.a),directions[reference]);
        const a=roll*Math.PI/180;
        const up=roll?plus(times(base.vertical,Math.cos(a)),times(base.lateral,Math.sin(a))):directions[reference];
        const frame=pipeFrame(minus(line.b,line.a),up);
        const restId=node.id+"_rest",gapMm=Number(d.get("Gap · mm")),stiffnessNmm=Number(d.get("Stiffness · N/mm"));
        const kept=(node.supports??[]).filter(s=>s.id!==restId&&s.id!==node.id+"_guide"&&s.id!==node.id+"_gde");
        if(kept.some(s=>s.family==="ANCHOR"))throw Error("Change the anchor type before adding a guide.");
        update({...node,supports:[...kept,{id:restId,hostSegmentId,family:"REST",gapMm:Number(d.get("Rest gap · mm")),sourceAttrs:{direction:frame.vertical}},
          {id:node.id+"_guide",hostSegmentId,family:"GUIDE",gapMm,localGuide:{up,stiffnessNmm,restId},sourceAttrs:{direction:frame.lateral,reference,roll}}]},"Bind rest and guide");
      })}>
        {host(guide?.hostSegmentId)}
        {axis("Local up",directions[String(guide?.sourceAttrs?.reference)]??guide?.localGuide?.up)}
        <label>Guide roll · °<input type="number" step="any" name="Guide roll · °" required
          defaultValue={Number(guide?.sourceAttrs?.roll??0)}/></label>
        <small>Positive rotation follows the right hand about the host from start to end. Rest and guide rotate together.</small>
        {number("Rest gap · mm",node.supports?.find(s=>s.id===guide?.localGuide?.restId)?.gapMm??0,true)}
        {number("Gap · mm",guide?.gapMm,true)}
        {number("Stiffness · N/mm",guide?.localGuide?.stiffnessNmm)}
        <button>Bind rest + guide</button>
      </form>
      {guide&&<><p className="mf-note">Guide normal · {String(guide.sourceAttrs?.direction)}<br/>Clearance {guide.gapMm} mm</p>
        <label>Trial normal motion · mm<input type="number" step="any" value={travel} onChange={e=>test(e.target.value)}/></label>
        {travel&&guide.localGuide&&guide.sourceAttrs?.direction!=null&&!layout.issues.some(x=>x.id===node.id)&&<p>Guide only · force on pipe (N) · {vectorText(gapResponse(guide.sourceAttrs!.direction as Vec3,
          (guide.sourceAttrs!.direction as Vec3).map(v=>v*Number(travel)) as Vec3,guide.gapMm!,guide.localGuide.stiffnessNmm))}</p>}
        <button onClick={()=>update({...node,kind:node.kind==="guide"?"free":node.kind,supports:node.supports?.filter(s=>s.id!==guide.id&&s.id!==guide.localGuide?.restId)},"Remove support pair")}>Remove support pair</button></>}
      <details><summary>Gas noise source</summary>
        <form onSubmit={form(d=>{
          const p1Pa=Number(d.get("Upstream · Pa")),p2Pa=Number(d.get("Downstream · Pa")),gamma=Number(d.get("Cp / Cv"));
          if(p1Pa<=p2Pa||gamma<=1)throw Error("Provide absolute P1 > P2 and Cp/Cv > 1.");
          update({...node,acousticSource:{...node.acousticSource,hostSegmentId:String(d.get("host")),p1Pa,p2Pa,gamma,
            massFlowKgS:Number(d.get("Flow · kg/s")),tempK:Number(d.get("Inlet · K")),
            molecularWeight:Number(d.get("MW · kg/kmol")),lowNoiseTrimDb:Number(d.get("Trim · dB"))}},"Bind gas noise source");
        })}>
          <p>AIV screening only · absolute gas pressures. Independent of the harmonic branch input.</p>
          {host(node.acousticSource?.hostSegmentId)}
          {number("Upstream · Pa",node.acousticSource?.p1Pa)}{number("Downstream · Pa",node.acousticSource?.p2Pa)}
          {number("Flow · kg/s",node.acousticSource?.massFlowKgS)}{number("Inlet · K",node.acousticSource?.tempK)}
          {number("MW · kg/kmol",node.acousticSource?.molecularWeight)}{number("Cp / Cv",node.acousticSource?.gamma)}
          {number("Trim · dB",node.acousticSource?.lowNoiseTrimDb,true)}
          <button>Attach gas source</button>
        </form>
        {node.acousticSource&&<button onClick={()=>update({...node,acousticSource:undefined},"Remove gas source")}>Remove gas source</button>}
      </details>
      <details><summary>Small-bore connection</summary>
        <form onSubmit={form(d=>{
          const branchOdMm=Number(d.get("SBC OD")),branchWallMm=Number(d.get("SBC wall"));
          if(branchOdMm<=2*branchWallMm)throw Error("Invalid SBC bore");
          update({...node,sbc:{branchOdMm,branchWallMm,overhangLengthM:Number(d.get("Reach · m")),cantileverMassKg:Number(d.get("Tip · kg")),
            hostSegmentId:String(d.get("host")),bracedTwoPlanes:d.has("braced"),socketWelded:d.has("socket")}},"Bind SBC");
        })}>
          {host(sbc?.hostSegmentId)}<p>Dimensions in mm</p>
          {number("SBC OD",sbc?.branchOdMm)}{number("SBC wall",sbc?.branchWallMm)}
          {number("Reach · m",sbc?.overhangLengthM)}{number("Tip · kg",sbc?.cantileverMassKg,true)}
          <label><input type="checkbox" name="braced" defaultChecked={sbc?.bracedTwoPlanes}/> Two-plane bracing</label>
          <label><input type="checkbox" name="socket" defaultChecked={sbc?.socketWelded}/> Socket weld</label>
          <button>Attach SBC</button>
        </form>
        {sbc&&<button onClick={()=>update({...node,sbc:undefined},"Remove SBC")}>Remove SBC</button>}
      </details>
      <details><summary>Straight thermowell</summary>
        <form onSubmit={form(d=>{
          const rootOdMm=Number(d.get("Probe OD")),boreMm=Number(d.get("Probe bore"));
          if(boreMm>=rootOdMm)throw Error("Invalid probe bore");
          update({...node,thermowell:{shape:"straight",rootOdMm,tipOdMm:rootOdMm,boreMm,lengthMm:Number(d.get("Insertion")),
            hostSegmentId:String(d.get("host"))}},"Bind thermowell");
        })}>
          {host(tw?.hostSegmentId)}<p>Dimensions in mm</p>
          {number("Probe OD",tw?.rootOdMm)}{number("Probe bore",tw?.boreMm,true)}{number("Insertion",tw?.lengthMm)}
          <button>Attach thermowell</button>
        </form>
        {tw&&<button onClick={()=>update({...node,thermowell:undefined},"Remove thermowell")}>Remove thermowell</button>}
      </details>
    </details>}
    {layout.issues.filter(i=>i.id===node.id).map((i,j)=><p key={j} className="mf-alert">{i.message}</p>)}
  </>;
}
