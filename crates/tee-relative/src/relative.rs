// Single-worker ABI. Double precision input and output buffers live in WASM.
// Layout is paired with teeRelative.ts. No pointers supplied by the caller.
thread_local! {
 static DATA: std::cell::RefCell<Vec<f64>>=const { std::cell::RefCell::new(Vec::new()) };
}
#[no_mangle]
pub extern "C" fn prepare(n:usize,q:usize)->usize{
 DATA.with(|buf|{
  let mut v=buf.borrow_mut();
  v.resize(15*n+5*q,0.);
  v.as_mut_ptr() as usize
 })
}
#[no_mangle]
pub extern "C" fn relative(n:usize,q:usize,e:f64,nu:f64,rho:f64)->usize{
 DATA.with(|buf|{
  let mut v=buf.borrow_mut();
  if v.len()!=15*n+5*q || n==0 || q==0 {return 0;}
  match run_relative(n,q,e,nu,rho,&v){
   Err(_)=>0,
   Ok(out)=>{*v=out;v.as_ptr() as usize}
  }
 })
}

fn run_relative(n:usize,q:usize,e:f64,nu:f64,rho:f64,v:&[f64])->Result<Vec<f64>,String>{
 let size=6*n;
 let fix=&v[3*n..9*n];
 let f=&v[9*n..15*n];
 let mut k=Vec::with_capacity(q*300);
 let mut cells=Vec::with_capacity(q);
 for el in v[15*n..].chunks_exact(5){
  let mut p=[[0.;3];4];
  let mut ids=[0;24];
  for i in 0..4{
   let j=el[i] as usize;
   if j>=n{return Err("node".into())}
   p[i].copy_from_slice(&v[3*j..3*j+3]);
   for d in 0..6 {ids[6*i+d]=6*j+d;}
  }
  let t=el[4];
  let (ke,_,_,_)=compute_mitc4_element_km_objective(&p,t,e,nu,rho)?;
  for (i,&a) in ids.iter().enumerate(){
   if fix[a]!=0.{continue}
   for (j,&b) in ids.iter().enumerate(){
    if b<=a && fix[b]==0. && ke[i][j].abs()>1e-24 {k.push(Triplet::new(a,b,ke[i][j]));}
   }
  }
  cells.push((p,t,ids,ke));
 }
 for i in 0..size {if fix[i]!=0.{k.push(Triplet::new(i,i,1.));}}
 let mat=SparseColMat::<usize,f64>::try_new_from_triplets(size,size,&k).map_err(|_|"assembly")?;
 let ch=mat.sp_cholesky(Side::Lower).map_err(|_|"factor")?;
 let u=ch.solve(&Col::<f64>::from_fn(size,|i|if fix[i]==0.{f[i]}else{0.}));
 // Internal nodal wrench minus actual external load, including pressure at supports.
 let mut out=vec![0.;13*n+24*q];
 let mut w=vec![0.;n];
 for i in 0..size{out[i]=u[i];out[size+i]=-f[i];}
 for (j,(p,t,id,ke)) in cells.iter().enumerate(){
  let a=id.map(|i|u[i]);
  let (vm,_,_,_,area)=recover_mitc4_quad_stresses(p,*t,e,nu,&a)?;
  for i in 0..4{
   let node=id[6*i]/6;
   w[node]+=area;out[12*n+node]+=area*vm[i];
  }
  for i in 0..24{
   let value=ke[i].iter().zip(a).map(|(k,x)|k*x).sum::<f64>();
   out[size+id[i]]+=value;
   out[13*n+24*j+i]=value;
  }
 }
 for i in 0..n{out[12*n+i]/=w[i];}
 if !out.iter().all(|x|x.is_finite()){return Err("invalid".into())}
 Ok(out)
}
