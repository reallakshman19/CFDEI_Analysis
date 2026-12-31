#![allow(dead_code)]
#[path="../../fea-kernel-rs/src/types.rs"] mod types;
#[path="../../fea-kernel-rs/src/frames.rs"] mod frames;
#[path="../../fea-kernel-rs/src/tee_shell_mesh.rs"] mod tee_shell_mesh;
mod shell_mitc4 {
 include!("../../fea-kernel-rs/src/shell_mitc4.rs");
 include!("relative.rs");
}
