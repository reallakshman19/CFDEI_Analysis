import type {PipingNetworkSpec,Vec3} from "@g3d/core-contracts";

/** Keep intentional face mates together when the user explicitly changes a fitting dimension.
 *  Anchor the edited fitting; propagate only across explicit mate spans, not neighboring pipes. */
export function restoreMatedFaces(net:PipingNetworkSpec,anchorId:string):PipingNetworkSpec{
  const nodes=new Map(net.nodes.map(n=>[n.id,n]));
  const seen=new Set([anchorId]);
  for(const id of seen){
    const current=nodes.get(id),part=current?.installed;
    if(!current||!part)continue;
    for(const s of net.segments){
      if(s.componentGraphic?.subtype!=="FLANGE_MATE")continue;
      const otherId=s.startNodeId===id?s.endNodeId:s.endNodeId===id?s.startNodeId:undefined;
      if(!otherId||seen.has(otherId))continue;
      const other=nodes.get(otherId),f=other?.installed;
      if(!other||!f||!(part.kind==="flange"||f.kind==="flange"))continue;
      const original=net.nodes.find(n=>n.id===id)!;
      const d=other.positionM.map((v,i)=>v-original.positionM[i]);
      const len=Math.hypot(...d);
      if(len<1e-9)continue;
      const dist=(part.sizeMm+f.sizeMm)/2000;
      const positionM=current.positionM.map((v,i)=>v+d[i]*dist/len) as Vec3;
      nodes.set(otherId,{...other,positionM});
      seen.add(otherId);
    }
  }
  return seen.size===1?net:{...net,nodes:net.nodes.map(n=>nodes.get(n.id)!)};
}
