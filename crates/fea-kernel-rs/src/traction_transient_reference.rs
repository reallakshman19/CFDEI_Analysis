use crate::shell_traction_transient::{Config,solve};
#[test]
#[ignore="actual bounded native history replay"]
fn native_coherent_surface_traction_history(){
 let root=std::path::PathBuf::from(std::env::var("CA_TRANSIENT_OUTPUT").unwrap());
 for name in ["coupon","coupon_fine","actual","actual_fine"]{
  let p=root.join(name);let c:Config=serde_json::from_slice(&std::fs::read(p.join("config.json")).unwrap()).unwrap();
  let r=solve(&c).unwrap();
  println!("{name}: {} samples, worst residual {}",r.points.len(),r.points.iter().map(|x|x.relative_equation_residual).fold(0.,f64::max));
  std::fs::write(p.join("native.json"),serde_json::to_vec(&r).unwrap()).unwrap();
 }
}
