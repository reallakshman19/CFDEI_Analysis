import { useState } from "react";

type Row={source:string;location:string;shell:number;solid:number;opposite:boolean};
/** Keep signed face comparisons separate from the scalar BS 7608 amplitude. */
export function parseShearEvidence(text:string):Row[]{
  const [head,...lines]=text.trim().split(/\r?\n/);
  const fields=head.split(",").map(s=>s.trim());
  const columns=["case","key","shell","x6"].map(s=>fields.indexOf(s));
  if(columns.includes(-1)||!lines.length)throw Error("Use the signed evidence CSV with case, key, shell and x6 columns.");
  return lines.map((line,i)=>{
    const cells=line.split(",");
    const [source,location,a,b]=columns.map(c=>cells[c]?.trim());
    if(!source||!location||!a||!b||!Number.isFinite(Number(a))||!Number.isFinite(Number(b))){
      throw Error("Incomplete signed comparison at row "+(i+2));
    }
    const shell=Number(a),solid=Number(b);
    return {source,location,shell,solid,opposite:(shell<0&&solid>0)||(shell>0&&solid<0)};
  });
}
export function ShearEvidence({csv,onChange}:{csv:string;onChange:(value:string)=>void}){
  const [error,setError]=useState("");
  let rows:Row[]=[];
  let warning=error;
  try{if(csv)rows=parseShearEvidence(csv);}catch(e){warning=String(e);}
  return <section className="rounded border border-amber-700 bg-amber-950/20 p-3 text-amber-100">
    <strong>Signed shear evidence · {rows.length?rows.filter(r=>r.opposite).length+" sign reversals":"13 unresolved benchmark reversals"}</strong>
    <p>Separate shell and solid checks. Do not infer weld acceptance from the S–N calculation or substitute unsigned amplitudes.</p>
    <label>Attach private comparison CSV (MPa)
      <input className="ml-2" type="file" accept=".csv" data-testid="signed-csv" onChange={async e=>{
        const file=e.target.files?.[0];if(!file)return;
        try{const content=await file.text();parseShearEvidence(content);onChange(content);setError("");}
        catch(reason){setError(String(reason));}
      }}/>
    </label>
    {csv&&<button className="underline" onClick={()=>onChange("")}>Remove comparison</button>}
    {warning&&<p role="alert">{warning}</p>}
    {!!rows.length&&<table className="mt-2 w-full text-left font-mono text-[11px]">
      <thead><tr><th>Case</th><th>Face / station</th><th>Shell MPa</th><th>Solid X6 MPa</th><th>Check</th></tr></thead>
      <tbody>{rows.map((r,i)=><tr key={i} className="border-t border-amber-900">
        <td>{r.source}</td><td>{r.location}</td><td>{r.shell}</td><td>{r.solid}</td>
        <td>{r.opposite?"Opposite sign":r.shell===0||r.solid===0?"Zero · review":"Review magnitude"}</td>
      </tr>)}</tbody>
    </table>}
  </section>;
}
