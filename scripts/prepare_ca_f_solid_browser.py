import json,csv,pathlib,sys
root=pathlib.Path(sys.argv[1]);p=root/"fillet_h2"
def flat(name,typ):
 with (p/name).open() as f:return [typ(x) for row in csv.reader(f) for x in row]
with (p/"gauges.csv").open() as f:gs=[int(row[0]) for row in csv.reader(f)]
r=json.loads((p/"dynamic-native-2.json").read_text())
packet={"sourceId":"synthetic-explicit-double-fillet-h2","evidenceRef":"Actual source-qualified synthetic mesh, fixed far ends and signed 1kHz 100N top-face loading; separate from imported pipe","reviewConfirmed":False,"config":{"node_coords":flat("coords.csv",float),"tet10_conn":flat("conn.csv",int),"surface_tri6":flat("top-tri6.csv",int),"fixed_nodes":flat("fixed.csv",int),"gauge_nodes":gs,"material":{"youngs_modulus_pa":200e9,"poissons_ratio":.3,"density_kg_m3":7850,"yield_strength_pa":250e6},"dt_s":r["dt_s"],"total_force_history_n":r["loads"],"rayleigh_alpha_per_s":20,"rayleigh_beta_s":1e-6}}
(root/"solid-browser-setup.json").write_text(json.dumps(packet,separators=(",",":")))
