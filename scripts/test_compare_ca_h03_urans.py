"""Synthetic contract falsifiers only, not actual engineering benchmark results."""
import hashlib, json, math, tempfile, unittest, zipfile, subprocess, sys
from pathlib import Path
from compare_ca_h03_urans import compare, EXPECTED, shear_probes

class TestH03(unittest.TestCase):
    def fixture(self,p,tag, *, mismatch=False, torn=False, bad_receipt=False, wrong_source=False, flux_bad=False, invalid_gate=False, hidden_courant=False, missing_residual=False, divergent_k=False):
        tier, dt=EXPECTED[tag]
        mesh=b'fake-wall' if tag=='wall1' else b'fake-guard'
        q=.002948
        rho=998.3
        dynamic=(q/(math.pi*(.05/3)**2/4))**2/2
        k={'wall1':1.02,'guard10':1.0,'guard10_time':.99}[tag]
        if divergent_k: k *= 3
        log = f"Courant Number mean: 0.1 max: {1.2 if invalid_gate or hidden_courant else .5}\n" + "".join(
            f"Solver: Solving for {name}, Initial residual = 0.001, Final residual = 1e-8, No Iterations 8\n"
            for name in ("p","Ux","Uy","Uz","k","omega") if not (missing_residual and name=="omega")) + "End\n"
        control=dict(tier=tier,dtS=dt,endTimeS=.6,sampleIntervalS=.002,cells=100 if tag=='wall1' else 120,
            radialCells=8 if tag=='wall1' else 10,Qm3s=.003 if wrong_source else q,rhoKgM3=rho,
            nuM2s=1e-6,sourceDoi='10.1016/j.ijmultiphaseflow.2018.04.019',entranceDiameters=40,outletXM=1.5,
            P2Interior=True,sectionCells=8,zoneProbeLocationsM=[[0,0,0]]*6,postStartupWindowsS=[[.3,.4],[.4,.5],[.5,.6]],
            geometrySha256=hashlib.sha256(mesh).hexdigest(),checkpointSHA256={'p':'wrong' if mismatch else 'same'})
        rec=dict(numericalCompletion=True,actualCells=control['cells'],blocks=[dict(KplaneMean=k+.05 if bad_receipt else k)]*3,
                 stationarityGate=True,fluxGate=True,CourantGate=not invalid_gate,linearResidualGate=True)
        with zipfile.ZipFile(p,'w') as z:
            for n,data in {'uransControl.json':json.dumps(control),'h03-urans-result.json':json.dumps(rec),'transient-status.txt':'EXECUTED',
                'log.pimpleFoam':log,'log.checkMesh':f"cells: {control['cells']}\nMesh OK\n",'system/blockMeshDict':mesh}.items():z.writestr(n,data)
            for group,file,values in [('P1','surfaceFieldValue.dat',[dynamic*k]),('P2','surfaceFieldValue.dat',[0]),
                ('Throat','surfaceFieldValue.dat',[-20]),('InletFlux','surfaceFieldValue.dat',[-q]),
                ('OutletFlux','surfaceFieldValue.dat',[q*1.01 if flux_bad else q]),('wallTaps','p',[dynamic*k,0]),
                ('throatWall','p',[-21]*7),('zoneWall','yPlus',[1.2]*6),('zoneWall','wallShearStress',[1,0,0]*6)]:
                z.writestr(f'postProcessing/{group}/0/{file}',"".join(f'{i*.002:.6f} '+" ".join(map(str,values))+'\n' for i in range(1,300 if torn else 301)))
    def run_variants(self,**kwargs):
        with tempfile.TemporaryDirectory() as d:
            paths=[]
            for tag in EXPECTED:
                p=Path(d)/(tag+'.zip'); self.fixture(p,tag,**(kwargs if tag=='guard10_time' else {})); paths.append(p)
            return compare(paths)
    def test_consistent(self):
        r=self.run_variants()
        self.assertTrue(r['allRunNumericalGates'])
        self.assertTrue(r['pairwiseKPlaneSensitivityGate'])
        self.assertEqual(r['status'],'NUMERICAL_REVIEW_PHYSICAL_HOLD')
        self.assertAlmostEqual(r['comparisons']['time_step_same_mesh']['KplaneMean']['signedDelta'],-.01)
        self.assertAlmostEqual(r['comparisons']['wall_and_radial_resolution']['KplaneMean']['absolutePctOfSecond'],2)
    def test_partial(self):
        with tempfile.TemporaryDirectory() as d:
            paths = []
            for tag in ("wall1","guard10"):
                p=Path(d)/(tag+".zip");self.fixture(p,tag);paths.append(p)
            r=compare(paths)
            self.assertEqual(r["status"],"PARTIAL_NUMERICAL_REVIEW_PHYSICAL_HOLD")
            self.assertFalse(r["timeStepComparisonAvailable"])
            self.assertFalse(r["allRunNumericalGates"])
            self.assertIsNone(r['pairwiseKPlaneSensitivityGate'])
            self.assertTrue(r["availableRunNumericalGates"])
            self.assertNotIn("time_step_same_mesh",r["comparisons"])
    def test_signed_wall_vectors(self):
        rows = {i: [-2,3,4, 0,0,0, 2,0,0, -2,0,0, 2,0,0, 1,0,0] for i in range(50)}
        receipt=shear_probes(rows,0,1000)
        self.assertEqual(receipt["wallShearVectorPaMean"][0],[-2000,3000,4000])
        self.assertEqual(receipt["wallShearOppositeStraightReferenceFraction"],[1,0,0,1,0,0])
        for row in rows.values(): row[-3:]=[0,0,0]
        self.assertEqual(shear_probes(rows,0,1000)["wallShearOppositeStraightReferenceFraction"],[None]*6)
    def test_incomplete(self):
        with self.assertRaisesRegex(ValueError,'incomplete final window'):self.run_variants(torn=True)
    def test_checkpoint_change(self):
        with self.assertRaisesRegex(ValueError,'initial checkpoint differs'):self.run_variants(mismatch=True)
    def test_receipt_mismatch(self):
        with self.assertRaisesRegex(ValueError,'raw/receipt K disagreement'):self.run_variants(bad_receipt=True)
    def test_source_mismatch(self):
        with self.assertRaisesRegex(ValueError,'wrong pinned physical source'):self.run_variants(wrong_source=True)
    def test_flow_gate(self):
        self.assertFalse(self.run_variants(flux_bad=True)['allRunNumericalGates'])
    def test_courant_gate(self):
        r=self.run_variants(invalid_gate=True)
        self.assertFalse(r['allRunNumericalGates'])
        self.assertEqual(r['status'],'HOLD_WITHIN_RUN_NUMERICAL_GATES')
    def test_false_receipt_gate(self):
        r=self.run_variants(hidden_courant=True)
        self.assertFalse(r['runs']['guard10_time']['receiptGateAgreement'])
        self.assertFalse(r['allRunNumericalGates'])
    def test_missing_residual(self):
        r=self.run_variants(missing_residual=True)
        self.assertFalse(r['runs']['guard10_time']['independentlyRecomputedGates']['linearResidualGate'])
        self.assertFalse(r['allRunNumericalGates'])
    def test_stationary_but_different(self):
        r=self.run_variants(divergent_k=True)
        self.assertTrue(r['allRunNumericalGates'])
        self.assertEqual(r['crossRunConvergence'],'NOT_ESTABLISHED_PAIRWISE_SENSITIVITY_ONLY')
        self.assertEqual(r['physicalQualification'],'HOLD')
        self.assertGreater(r['comparisons']['time_step_same_mesh']['KplaneMean']['absolutePctOfSecond'],50)
        self.assertFalse(r['pairwiseKPlaneSensitivityGate'])
        self.assertEqual(r['status'],'HOLD_PAIRWISE_K_SENSITIVITY')
    def test_cli_bad_courant(self):
        with tempfile.TemporaryDirectory() as d:
            paths=[]
            for tag in EXPECTED:
                p=Path(d)/(tag+".zip");self.fixture(p,tag,invalid_gate=tag=="guard10_time");paths.append(str(p))
            proc=subprocess.run([sys.executable,str(Path(__file__).with_name("compare_ca_h03_urans.py")),*paths],capture_output=True,text=True)
            self.assertEqual(proc.returncode,1)
            self.assertEqual(json.loads(proc.stdout)["status"],"HOLD_WITHIN_RUN_NUMERICAL_GATES")

if __name__=='__main__':unittest.main()
