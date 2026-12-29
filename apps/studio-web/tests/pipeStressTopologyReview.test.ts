import {readFileSync} from "node:fs";
import {describe,it,expect} from "vitest";
import {projectReviewedVisualMarkers,reviewNetworkForPipeStress,type PipeStressReviewInput,type PipingNetworkSpec} from "@g3d/core-contracts";
import {parseUxmlToPipingNetwork} from "@g3d/ei-aviff";
describe("source-backed visual marker topology projection",()=>{
  it("offers exactly eight actual WT01 support markers, never auto-applies",()=>{
    const net=parseUxmlToPipingNetwork(readFileSync(new URL("./fixtures/uxml/WT01_C2.uxml",import.meta.url),"utf8")).network;
    const before=JSON.stringify(net);const p=projectReviewedVisualMarkers(net);
    expect(p.proposals).toHaveLength(8);expect(p.excludedIds).toEqual([]);expect(p.network.nodes).toHaveLength(44);
    const selected=p.proposals.map(x=>x.id);const q=projectReviewedVisualMarkers(net,selected);
    expect(q.network.nodes).toHaveLength(36);expect(q.network.segments).toHaveLength(34);
    expect(q.network.nodes.flatMap(n=>n.supports??[])).toHaveLength(12);
    expect(JSON.stringify(net)).toBe(before);
    const reviewed=reviewNetworkForPipeStress(net,{excludedVisualMarkerProposalIds:selected,material:{} as PipeStressReviewInput["material"],operatingBySegment:{},supportsByRecord:{}});
    expect(reviewed.issues.filter(x=>x.code==="ISOLATED_NODE")).toHaveLength(0);
    expect(reviewed.spec).toBeNull(); // Fittings and input authority still HOLD.
    const stale=projectReviewedVisualMarkers(net,[...selected,"exclude-visual-marker:uxml_n_1"]);
    expect(stale.rejectedIds).toHaveLength(1);expect(stale.network.nodes).toHaveLength(44);
  });
  it("rejects a marker when source authority, host station, or sole visual identity changes",()=>{
    const net=parseUxmlToPipingNetwork(readFileSync(new URL("./fixtures/uxml/WT01_C2.uxml",import.meta.url),"utf8")).network;
    const p=projectReviewedVisualMarkers(net).proposals[0];
    const changed=structuredClone(net);changed.nodes.find(n=>n.id===p.markerNodeId)!.sourceAnchorIds!.push("unrelated-physical-anchor");
    expect(projectReviewedVisualMarkers(changed,[p.id]).rejectedIds).toEqual([p.id]);
    const bad=structuredClone(net);const host=bad.nodes.find(x=>x.id===p.hostNodeId)!;host.supports![0].sourceAttrs!.stationMm=123456789;
    expect(projectReviewedVisualMarkers(bad,[p.id]).rejectedIds).toEqual([p.id]);
  });
});
