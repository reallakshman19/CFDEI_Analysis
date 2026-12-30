"""Synthetic contract falsifiers only, not actual engineering benchmark results."""
import hashlib, json, math, tempfile, unittest, zipfile
from pathlib import Path
from compare_ca_h03_urans import compare, EXPECTED, shear_probes

class TestH03(unittest.TestCase):
    def fixture(self,p,tag, *, mismatch=False, torn=False, bad_receipt=False, wrong_source=False, flux_bad=False, invalid_gate=False):
        tier, dt=EXPECTED[tag]
        mesh=b'fake-wall' if tag=='wall1' else b'fake-guard'
        q=.002948
        rho=998.3
        dynamic=(q/(math.pi*(.05/3)**2/4))**2/2
        k={'wall1':1.02,'guard10':1.0,'guard10_time':.99}[tag]
        control=dict(tier=tier,dtS=dt,endTimeS=.6,sampleIntervalS=.002,cells=100 if tag=='wall1' else 120,
            radialCells=8 if tag=='wall1' else 10,Qm3s=.003 if wrong_source else q,rhoKgM3=rho,
            nuM2s=1e-6,sourceDoi='10.1016/j.ijmultiphaseflow.2018.04.019',entranceDiameters=40,outletXM=1.5,
            P2Interior=True,sectionCells=8,zoneProbeLocationsM=[[0,0,0]]*6,postStartupWindowsS=[[.3,.4],[.4,.5],[.5,.6]],
            geometrySha256=hashlib.sha256(mesh).hexdigest(),checkpointSHA256={'p':'wrong' if mismatch else 'same'})
        rec=dict(numericalCompletion=True,actualCells=control['cells'],blocks=[dict(KplaneMean=k+.05 if bad_receipt else k)]*3,
                 stationarityGate=True,fluxGate=True,CourantGate=not invalid_gate,linearResidualGate=True)
        with zipfile.ZipFile(p,'w') as z:
            for n,data in {'uransControl.json':json.dumps(control),'h03-urans-result.json':json.dumps(rec),'transient-status.txt':'EXECUTED',
                'log.pimpleFoam':'End\n','log.checkMesh':f"cells: {control['cells']}\nMesh OK\n",'system/blockMeshDict':mesh}.items():z.writestr(n,data)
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
        self.assertFalse(self.run_variants(invalid_gate=True)['allRunNumericalGates'])

if __name__=='__main__':unittest.main()
