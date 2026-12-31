export type Mesh={
 node_coords:number[];quad_conn:number[];elem_thickness_m:number[];elem_region:number[];
 supports:{node_index:number;fixed_dofs:boolean[]}[];
 weld_toe_ring:number[];header_04t_ring:number[];header_10t_ring:number[];
 branch_04t_ring:number[];branch_10t_ring:number[];branch_top_ring:number[];
 header_mean_radius_m:number;branch_mean_radius_m:number;
};
export type Static={nodal_von_mises_f32:number[];nodal_disp_f32:number[];max_disp_m:number;max_von_mises_pa:number;dof_count:number};
