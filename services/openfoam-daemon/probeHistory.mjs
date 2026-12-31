/** Scalar OpenFOAM probe files, shared by the browser and the polling daemon.
 * A legacy numeric table has column identity only. Never claim spatial agreement for it. */
const number = (s) => {
  if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(s) || !Number.isFinite(+s))
    throw Error("Non-finite or invalid probe value: "+s);
  return +s;
};
const same = (a,b) => a.length===b.length && a.every((x,i)=>x===b[i]);

export function readPressure(text, expected) {
  const coords=[], out=[];
  let ids, width, identity;
  for(const raw of text.split(/\r?\n/)){
    const line=raw.trim();
    if(!line) continue;
    if(line.startsWith("#")){
      if(/^#\s*Probe\b/.test(line)){
        const m=line.match(/^#\s*Probe\s+(\d+)\s*\(([^()]+)\)\s*$/);
        if(!m || ids || out.length || +m[1]!==coords.length) throw Error("Missing, repeated or reordered probe ID");
        const xyz=m[2].trim().split(/\s+/).map(number);
        if(xyz.length!==3 || coords.some(p=>same(p,xyz))) throw Error("Invalid or duplicate probe coordinates");
        coords.push(xyz);
      }else if(/^#\s*Time\b/.test(line)){
        if(ids||out.length) throw Error("Repeated header or unreviewed restart");
        ids=line.replace(/^#\s*Time\b/,"").trim().split(/\s+/);
        if(ids.some((x,i)=>x!==String(i)&&x!=="Probe"+i)) throw Error("Probe column order does not match IDs");
        width=ids.length;
        if(coords.length&&coords.length!==width)throw Error("Missing probe coordinates");
        if(!coords.length&&ids[0]==="0")throw Error("Missing native probe identity");
      }
      continue;
    }
    const values=line.split(/\s+/).map(number);
    const timeS=values.shift();
    if(!out.length){
      if(coords.length&&!ids) throw Error("Missing probe Time header");
      if(expected!==undefined){
        if(!Array.isArray(expected)||!expected.length||expected.length!==coords.length||
           coords.some((p,i)=>!Array.isArray(expected[i])||expected[i].length!==3||p.some((x,j)=>{
             const y=expected[i][j];return !Number.isFinite(y)||Math.abs(x-y)>1e-9+1e-8*Math.abs(y);
           }))) throw Error("Probe coordinates differ from the requested locations");
      }
      width??=values.length;
      identity=coords.length ? (expected?"matched":"declared") : "column-only";
    }
    if(!width||values.length!==width)throw Error("Incomplete or extra probe columns at time "+timeS);
    if(out.length && !(timeS>out.at(-1).timeS))throw Error("Duplicate or reversed probe time. Check for a restart.");
    out.push({timeS,probe0Pa:values[0],probe1Pa:values[1],pressuresPa:values,locationsM:coords,identity});
  }
  if(!out.length) throw Error("No pressure samples");
  return out;
}

/** Exporter's acousticProbes subset only. A missing dictionary means no spatial confirmation. */
export function requestedLocations(dict) {
  const body=dict.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g,"").match(/\bacousticProbes\s*\{([^{}]*)\}/)?.[1];
  if(!body)return;
  const list=body.match(/\bprobeLocations\s*\(([\s\S]*?)\)\s*;/)?.[1];
  if(!list||list.replace(/\([^()]*\)/g,"").trim())throw Error("Unresolved probeLocations");
  return [...list.matchAll(/\(([^()]+)\)/g)].map(m=>m[1].trim().split(/\s+/).map(number));
}

/** Compare the whole overlapping suffix so an already displayed sample cannot change. */
export function unseenPressure(previous, next) {
  if(!previous?.length)return next;
  const first=next[0],last=previous.at(-1);
  if(!first||JSON.stringify(last.locationsM)!==JSON.stringify(first.locationsM)||
    last.identity!==first.identity||last.pressuresPa.length!==first.pressuresPa.length)
    throw Error("Restart changed probe identity");
  const offset=previous.findIndex(r=>r.timeS===first.timeS);
  if(offset<0)throw Error("Probe restart has no matching boundary sample");
  const count=previous.length-offset;
  for(let i=0;i<count;i++){
    const a=previous[offset+i],b=next[i];
    if(!b||a.timeS!==b.timeS||!same(a.pressuresPa,b.pressuresPa))
      throw Error("Restart removed or altered a pressure sample at "+a.timeS);
  }
  return next.slice(count);
}

/** While a solver writes, even a syntactically valid final token may be incomplete. */
export function pressureUpdate(previous,raw,expected,finished){
  const complete=finished?raw:raw.slice(0,raw.lastIndexOf("\n")+1);
  if(!finished&&!/^\s*[^#\s]/m.test(complete))return [];
  return unseenPressure(previous,readPressure(complete,expected));
}

/** Field dimensions, not the file name, identify kinematic versus dynamic pressure. */
export function pressureUnit(field){
  const d=field.match(/\bdimensions\s*\[([^\]]+)\]/)?.[1]?.trim().split(/\s+/).join(" ");
  if(d==="0 2 -2 0 0 0 0")return "m²/s²";
  if(d==="1 -1 -2 0 0 0 0")return "Pa";
  return "unverified";
}
