/** Equilibrium section moment envelope for an element carrying uniform body load.
 * The maximum weighted bending norm is found from the cubic derivative of
 * its square, not just the end moments; axial and bending maxima are summed
 * conservatively when their stations differ. */
export function uniformSectionEnvelope(fl:Float64Array,w:readonly number[],L:number,ii:number,io:number){
 const a=[ii*fl[5],io*fl[4]],b=[-ii*fl[1]*L,io*fl[2]*L],c=[-ii*w[1]*L*L/2,io*w[2]*L*L/2];
 const dot=(u:number[],v:number[])=>u[0]*v[0]+u[1]*v[1];
 const d=[dot(a,b),dot(b,b)+2*dot(a,c),3*dot(b,c),2*dot(c,c)];
 const scale=Math.max(...d.map(Math.abs),1e-30),q=d.map(v=>v/scale);
 const f=(x:number)=>((q[3]*x+q[2])*x+q[1])*x+q[0];
 const breaks=[0,1],A=3*q[3],B=2*q[2],C=q[1],disc=B*B-4*A*C;
 if(Math.abs(A)<1e-14){if(Math.abs(B)>1e-14)breaks.push(-C/B);}
 else if(disc>=0){breaks.push((-B-Math.sqrt(disc))/(2*A),(-B+Math.sqrt(disc))/(2*A));}
 const knots=breaks.filter(x=>x>=0&&x<=1).sort((x,y)=>x-y),stations=[...knots];
 for(let i=0;i+1<knots.length;i++){let lo=knots[i],hi=knots[i+1],v=f(lo);if(v*f(hi)>=0)continue;for(let j=0;j<60;j++){const mid=(lo+hi)/2,k=f(mid);if(v*k<=0){hi=mid;}else{lo=mid;v=k;}}stations.push((lo+hi)/2);}
 const bendingNm=Math.max(...stations.map(x=>Math.hypot(a[0]+b[0]*x+c[0]*x*x,a[1]+b[1]*x+c[1]*x*x)),Math.hypot(ii*fl[11],io*fl[10]));
 return {bendingNm,axialN:Math.max(Math.abs(fl[0]),Math.abs(fl[0]+w[0]*L),Math.abs(fl[6])),torsionNm:Math.max(Math.abs(fl[3]),Math.abs(fl[9]))};
}
