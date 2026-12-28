import { describe, expect, it } from "vitest";
import { parsePcfToPipingNetwork, exportPipingNetworkToUxml, parseUxmlToPipingNetwork } from "@g3d/ei-aviff";
const parse=(text:string)=>parsePcfToPipingNetwork(text);
const len=(n:ReturnType<typeof parse>,s:typeof n.segments[number])=>{
  const a=n.nodes.find(x=>x.id===s.startNodeId)!,b=n.nodes.find(x=>x.id===s.endNodeId)!;
  return Math.hypot(...a.positionM.map((x,i)=>x-b.positionM[i]));
};
const degree=(n:ReturnType<typeof parse>,id:string)=>n.segments.filter(s=>s.startNodeId===id||s.endNodeId===id).length;
describe("CA-W01B PCF topology and source units",()=>{
  it("replays source-derived Bentley inch endpoints, not a full original file or wall mapping",()=>{
    // Bentley AutoPIPE KB0045444, public example: inch coordinates, nominal 2 in.
    const n=parse("ISOGEN-FILES ISOGEN.FLS\nUNITS-CO-ORDS INCH\nUNITS-BORE INCH\nPIPE\n END-POINT -462.75 99.6683 0.9727 2\n END-POINT -462.75 122.8750 0.9727 2\n");
    expect(n.segments).toHaveLength(1);
    expect(n.segments[0].outerDiameterMm).toBe(60.3);
    expect(len(n,n.segments[0])).toBeCloseTo(23.2067*0.0254,10);
    expect(n.uxmlMeta?.diagnostics.some(d=>d.code==="ASSUMED_PCF_WALL")).toBe(true);
    expect(n.nodes.some(x=>x.kind==="anchor")).toBe(false);
  });
  it("DN20 (not NPS20), attached connection token, coords in mm",()=>{
    const n=parse("UNITS-CO-ORDS MM\nUNITS-BORE MM\nPIPE\n END-POINT 0 0 0 20BW\n END-POINT 1000 0 0 20BW\n");
    expect(n.segments[0].npsLabel).toBe('0.75"');expect(n.segments[0].outerDiameterMm).toBe(26.7);expect(len(n,n.segments[0])).toBe(1);
  });
  it("tee connects both main legs and branch through the declared centre",()=>{
    const n=parse("UNITS-CO-ORDS MM\nUNITS-BORE INCH\nPIPELINE-REFERENCE A\nTEE\n END-POINT 0 0 0 6\n CENTRE-POINT 1000 0 0\n END-POINT 2000 0 0 6\n BRANCH1-POINT 1000 1000 0 2\n");
    const t=n.nodes.find(x=>x.kind==="tee")!;expect(t.positionM).toEqual([1,0,-0]);expect(degree(n,t.id)).toBe(3);expect(n.segments.length).toBe(3);expect(t.branchOdMm).toBe(60.3);expect(n.segments.map(s=>len(n,s))).toEqual([1,1,1]);
    const q=parseUxmlToPipingNetwork(exportPipingNetworkToUxml(n)).network;expect(q.nodes.length).toBe(n.nodes.length);expect(q.segments).toEqual(n.segments);
  });
  it("CROSS retains both independently sized branches",()=>{
    const n=parse("UNITS-CO-ORDS MM\nUNITS-BORE INCH\nCROSS\n END-POINT 0 0 0 6\n END-POINT 2000 0 0 6\n CENTRE-POINT 1000 0 0\n BRANCH1-POINT 1000 1000 0 2\n BRANCH2-POINT 1000 -1000 0 3\n");
    expect(n.segments).toHaveLength(4);expect(degree(n,n.nodes.find(x=>x.kind==="tee")!.id)).toBe(4);expect(n.segments.map(s=>s.outerDiameterMm)).toEqual([168.3,168.3,60.3,88.9]);
  });
  it("outlet with centre and branch only splits its unique physical host; support splits at separate station",()=>{
    // Isogen OLET/TEE-SET-ON fields: CENTRE-POINT and BRANCH1-POINT are sufficient; independent simple fixture.
    const n=parse("UNITS-CO-ORDS MM\nUNITS-BORE INCH\nPIPELINE-REFERENCE A\nPIPE\n END-POINT 0 0 0 6\n END-POINT 6000 0 0 6\nOLET\n CENTRE-POINT 2000 0 0\n BRANCH1-POINT 2000 1000 0 2\nSUPPORT\n CO-ORDS 4000 0 0\n");
    const tee=n.nodes.find(x=>x.kind==="tee")!,guide=n.nodes.find(x=>x.kind==="guide")!;expect(degree(n,tee.id)).toBe(3);expect(degree(n,guide.id)).toBe(2);expect(n.segments).toHaveLength(4);expect(n.segments.map(s=>len(n,s)).sort()).toEqual([1,2,2,2]);
  });
  it("coincident terminal nodes from distinct pipeline references are not merged",()=>{
    const n=parse("UNITS-CO-ORDS MM\nUNITS-BORE INCH\nPIPELINE-REFERENCE A\nPIPE\n END-POINT 0 0 0 6\n END-POINT 1000 0 0 6\nPIPELINE-REFERENCE B\nPIPE\n END-POINT 1000 0 0 6\n END-POINT 2000 0 0 6\n");
    expect(n.nodes).toHaveLength(4);expect(n.segments).toHaveLength(2);
  });
});
