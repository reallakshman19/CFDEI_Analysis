import {describe,expect,it} from "vitest";
import {parseEitProject} from "@g3d/ei-aviff";
const source={options:{title:"EIT parser control",version:5},pipes:[{pi:1,nb:"2''",sch:"40",od:60.3,wt:3.91}],streams:[{si:1,phase:"gas",mfr:300,rho:5,dv:0.00002,p:4,c:400}],lines:[{rid:"L1",pi:1,si:1,modules:"fit",fit_data:[{span:0.45}]}]};
describe("CA-W01B EIT source identity and validity",()=>{
 it("short declared spans are preserved with no fabricated anchor",()=>{const n=parseEitProject(JSON.stringify(source));expect(n.network.nodes[1].positionM[0]).toBe(.45);expect(n.network.nodes.some(x=>x.kind==="anchor")).toBe(false);expect(n.network.uxmlMeta?.diagnostics.some(d=>d.code==="EIT_SCHEMATIC_RACK")).toBe(true);});
 it("rejects duplicate source line and pipe identities",()=>{expect(()=>parseEitProject(JSON.stringify({...source,lines:[source.lines[0],source.lines[0]]}))).toThrow(/Duplicate/);expect(()=>parseEitProject(JSON.stringify({...source,pipes:[source.pipes[0],source.pipes[0]]}))).toThrow(/Duplicate/);});
 it("does not substitute pipe/stream 1 when another identity is absent",()=>{const n=parseEitProject(JSON.stringify({...source,lines:[source.lines[0],{...source.lines[0],rid:"L2",pi:999}]}));expect(n.network.segments).toHaveLength(1);expect(n.network.uxmlMeta?.diagnostics.some(d=>d.code==="EIT_UNRESOLVED_PIPE_OR_STREAM"&&d.recordId==="L2")).toBe(true);});
 it("refuses embedded unsafe keys and malformed mechanism data rather than treating as empty",()=>{expect(()=>parseEitProject(JSON.stringify({...source,lines:[{...source.lines[0],fit_data:'[{"__proto__":{}}]'}]}))).toThrow(/prototype/i);expect(()=>parseEitProject(JSON.stringify({...source,lines:[{...source.lines[0],fit_data:'[malformed]'}]}))).toThrow();});
});
