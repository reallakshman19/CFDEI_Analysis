#!/usr/bin/env python3
"""Reproduce CA-G03 source receipts from DOI 10.14278/rodare.419.
Dependencies: Python 3.11+, CoolProp==7.2.0, numpy==2.2.6, py7zr==1.0.0.
Raw WMS records are retained privately, not embedded in production. Public, attributed
numeric fixture is generated from the published dataset and independently calculated EOS.
"""
import argparse
import csv
import hashlib
import json
import pathlib
import tempfile
import urllib.request

import CoolProp.CoolProp as cp
import numpy as np
import py7zr

SOURCE = 'https://rodare.hzdr.de/record/419'
PAPER = 'https://doi.org/10.1002/cite.202000220'
BUCKET = 'https://rodare.hzdr.de/api/files/6f787c3e-9cbc-4548-bb06-e26f22547a9c/'
HASH = {
    'overview.csv': 'a656758542e753751cc109e6c4f3c318bf0d2476c21a1a3f9dce869fb89888ba',
    'void.7z': 'd00060a549691e731838c20ac0f0c38b0b37d0a5c441e45c3997a1183d7b3f44',
}
ATTR = 'Döß, Schubert, Hampel, Wiezorek (2020), RODARE data v1, DOI 10.14278/rodare.419, CC BY 4.0.'
EOS = 'CoolProp HEOS Novec649 v7.2.0 git 98b3523d5daa98454618d381d2ae53f7471d216b'
EOS_REF = 'https://coolprop.org/fluid_properties/fluids/Novec649.html'

def download(src):
    src.mkdir(exist_ok=True, parents=True)
    for name, digest in HASH.items():
        path = src / name
        if not path.exists():
            with urllib.request.urlopen(BUCKET + name, timeout=90) as r:
                path.write_bytes(r.read())
        if hashlib.sha256(path.read_bytes()).hexdigest() != digest:
            raise ValueError(f'Unexpected source checksum: {name}')

def read_sensor(path):
    a = np.loadtxt(path, skiprows=2)
    if a.ndim != 2 or a.shape[1] != 2 or not np.isfinite(a).all():
        raise ValueError('Expected finite raw two-column time and void records')
    dt = np.diff(a[:, 0])
    values = a[:, 1]/100
    if a[0,0] != 0 or np.max(np.abs(dt - .0004)) > 1e-10:
        raise ValueError('WMS 2.5 kHz time grid changed')
    # Raw WMS has documented source-level 2 ppm overshoot at dry-out. Preserve
    # every value; report rather than silently clamping. Reject gross invalidity.
    if values.min() < -1e-5 or values.max() > 1+1e-5:
        raise ValueError('WMS grossly outside physical range')
    return {
        'sampleCount': len(a), 'sampleRateHz': 2500, 'lastTimeS': float(a[-1,0]),
        'meanVoid': float(values.mean()), 'stdVoid': float(values.std()),
        'outOfRangeSamples': int(((values<0)|(values>1)).sum()),
        'outOfRangePolicy': 'PRESERVE_UNCLIPPED_MEASUREMENT',
        'minVoid': float(values.min()), 'maxVoid': float(values.max()),
        'p05': float(np.quantile(values,.05)), 'p95': float(np.quantile(values,.95)),
        'rawSha256': hashlib.sha256(path.read_bytes()).hexdigest(),
    }

def main():
    p=argparse.ArgumentParser()
    p.add_argument('--source', type=pathlib.Path, required=True)
    p.add_argument('--output', type=pathlib.Path, required=True)
    p.add_argument('--fixture', type=pathlib.Path)
    p.add_argument('--download', action='store_true')
    args=p.parse_args()
    if args.download: download(args.source)
    else:
        for name, digest in HASH.items():
            if hashlib.sha256((args.source/name).read_bytes()).hexdigest()!=digest:
                raise ValueError(f'Unexpected source checksum: {name}')
    f='HEOS::Novec649'
    if cp.get_global_param_string('version')!='7.2.0' or cp.get_global_param_string('gitrevision')!='98b3523d5daa98454618d381d2ae53f7471d216b':
        raise ValueError('Pinned EOS revision changed')
    cases=[]
    with tempfile.TemporaryDirectory() as t:
        with py7zr.SevenZipFile(args.source/'void.7z') as archive:
            archive.extractall(t)
        with (args.source/'overview.csv').open(encoding='latin1') as fp:
            rows=list(csv.reader(fp,delimiter=';'))
        for row in rows[1:]:
            if not row: continue
            i,name,*fields=row
            m, dp, dt, declared_q, pub_rhog, pub_rhol,pf,tf,summary1,summary2=map(lambda v:float(v.replace(',','.')),fields)
            p_out=pf*1e5
            p_in=(pf+dp)*1e5
            t_in=tf+dt+273.15
            phase=cp.PhaseSI('P',p_in,'T',t_in,f)
            if phase!='liquid': raise ValueError('Source no longer upstream subcooled')
            hin=cp.PropsSI('Hmass','P',p_in,'T',t_in,f)
            hL=cp.PropsSI('Hmass','P',p_out,'Q',0,f)
            hG=cp.PropsSI('Hmass','P',p_out,'Q',1,f)
            rL=cp.PropsSI('Dmass','P',p_out,'Q',0,f)
            rG=cp.PropsSI('Dmass','P',p_out,'Q',1,f)
            ts=cp.PropsSI('T','P',p_out,'Q',0,f)
            up_sat=cp.PropsSI('T','P',p_in,'Q',0,f)
            q=cp.PropsSI('Q','P',p_out,'Hmass',hin,f)
            rho=cp.PropsSI('Dmass','P',p_out,'Hmass',hin,f)
            alpha=q*rho/rG
            if not 0<q<1: raise ValueError('Expected source flash to two-phase state')
            sensors=[]
            for x,suffix,expected in [(0.5,'_X_Sensor_1.epst',summary1),(3.5,'_Y_Sensor_2.epst',summary2)]:
                sensor=read_sensor(pathlib.Path(t)/'void'/(name+suffix))
                if abs(sensor['meanVoid']-expected)>0.000501:
                    raise ValueError('Raw WMS mean not reproducible to overview rounding')
                sensors.append(dict(sensor, stationM=x, overviewMeanVoid=expected))
            if sensors[0]['sampleCount']!=sensors[1]['sampleCount']:
                raise ValueError('Synchronized sensor series length mismatch')
            cases.append({
                'caseId':f'TERESA-{int(i):02d}', 'runId':name, 'sourceRef':SOURCE, 'paperRef':PAPER,
                'attribution':ATTR, 'eos':EOS, 'eosRef':EOS_REF, 'fluid':'Novec649',
                'upstreamPressureAbsPa':p_in, 'upstreamTemperatureK':t_in, 'upstreamPhase':'LIQUID',
                'upstreamSaturationTemperatureK':up_sat, 'feedPressureAbsPa':p_out,
                'feedMeasuredTemperatureK':tf+273.15, 'feedSaturationTemperatureK':ts,
                'upstreamEnthalpyJkg':hin,'satLiquidH_Jkg':hL,'satVapourH_Jkg':hG,
                'satLiquidDensityKgM3':rL,'satVapourDensityKgM3':rG,
                'massFlowKgS':m/3.6, 'lengthM':4, 'diameterM':.2,
                'measured':sensors,
                'sourceEstimatedQuality': declared_q, 'sourceEstimatedQualityBasis':'ISENTHALPIC_ESTIMATE_NOT_MEASURED',
                'publishedLiquidDensityKgM3':pub_rhol,'publishedVapourDensityKgM3':pub_rhog,
                'independentFlashQuality':q,'independentHEMVoid':alpha,
                'independentHEMVoidErrorsPct':[100*abs(alpha-s['meanVoid'])/s['meanVoid'] for s in sensors],
            })
    packet={'source':SOURCE,'paper':PAPER,'sourceSha256':HASH,'attribution':ATTR,'eos':EOS,
            'caseCount':len(cases),'measuredSeriesCount':sum(len(c['measured']) for c in cases),
            'sampleCountTotal':sum(s['sampleCount'] for c in cases for s in c['measured']),
            'limitations':['Measured quantities: cross-section void at 2 stations. Published mass quality is not experimental truth.',
              'Source paper reports valve make but no internal nozzle geometry or matched local valve P,T, phase-change rates and forces.',
              'No measured startup corresponding to synthetic FVM initial liquid fill. Compare only converged means.'],
            'cases':cases}
    args.output.parent.mkdir(parents=True,exist_ok=True)
    args.output.write_text(json.dumps(packet,indent=2,ensure_ascii=False,allow_nan=False)+'\n')
    if args.fixture:
        # Remove independent analytic targets from the input model; measured values never
        # enter solver state. Preserve only essential source properties and attribution.
        cols=('caseId','runId','sourceRef','paperRef','attribution','eos','eosRef','fluid',
            'upstreamPressureAbsPa','upstreamTemperatureK','upstreamPhase','upstreamSaturationTemperatureK',
            'feedPressureAbsPa','feedMeasuredTemperatureK','feedSaturationTemperatureK',
            'upstreamEnthalpyJkg','satLiquidH_Jkg','satVapourH_Jkg','satLiquidDensityKgM3','satVapourDensityKgM3',
            'massFlowKgS','lengthM','diameterM','measured','sourceEstimatedQuality','sourceEstimatedQualityBasis')
        fixtures=[]
        for c in cases:
            v={k:c[k] for k in cols}
            v['measured']=[{k:s[k] for k in ('stationM','meanVoid','sampleCount','sampleRateHz','rawSha256')} for s in c['measured']]
            fixtures.append(v)
        args.fixture.parent.mkdir(parents=True,exist_ok=True)
        args.fixture.write_text('import type {EquilibriumFlashSource} from "@g3d/core-contracts";\n'
          '// Generated with scripts/ca_g_teresa_source.py from CC-BY-4.0 RODARE data + pinned CoolProp EOS.\n'
          '// No raw files or fitted solver coefficients.\n'
          'export const TERESA_FLASH_CASES:EquilibriumFlashSource[] = '+json.dumps(fixtures,ensure_ascii=False,allow_nan=False,separators=(',', ':'))+';\n')
    print(f"{len(cases)} cases, {packet['sampleCountTotal']} measured samples, {packet['measuredSeriesCount']} series, EOS {EOS}")
if __name__=='__main__': main()
