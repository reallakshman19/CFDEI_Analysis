export interface SignalSample {
  timeS: number;
  value: number;
}

export interface SignalPsdResult {
  sampleCount: number;
  sampleRateHz: number;
  meanValue: number;
  rmsValue: number;
  acRmsValue: number;
  peakToPeak: number;
  dominantFreqHz: number;
  dominantAmp: number;
  freqsHz: number[];
  amplitudes: number[];
  psd: number[];
}

/**
 * Uniformly resamples time-history samples and computes a Hann-windowed single-sided
 * narrowband amplitude & PSD spectrum (mean removed) for OpenFOAM probe/force signals.
 */
export function computeSignalPsd(
  samples: readonly SignalSample[],
  maxGridPoints = 256
): SignalPsdResult {
  if (samples.length < 4) {
    return {
      sampleCount: samples.length,
      sampleRateHz: 0,
      meanValue: samples[0]?.value ?? 0,
      rmsValue: Math.abs(samples[0]?.value ?? 0),
      acRmsValue: 0,
      peakToPeak: 0,
      dominantFreqHz: 0,
      dominantAmp: 0,
      freqsHz: [],
      amplitudes: [],
      psd: [],
    };
  }

  const sorted = [...samples].sort((a, b) => a.timeS - b.timeS);
  const t0 = sorted[0].timeS;
  const t1 = sorted[sorted.length - 1].timeS;
  const duration = Math.max(1e-9, t1 - t0);
  const n = Math.max(16, Math.min(maxGridPoints, sorted.length));
  const dt = duration / (n - 1);
  const fs = 1 / dt;

  // Piecewise linear resampling onto uniform grid
  const y = new Float64Array(n);
  let cursor = 0;
  let sum = 0;
  let sqSum = 0;
  let minV = Infinity;
  let maxV = -Infinity;
  for (let i = 0; i < n; i += 1) {
    const t = t0 + i * dt;
    while (cursor < sorted.length - 2 && sorted[cursor + 1].timeS < t) cursor += 1;
    const a = sorted[cursor];
    const b = sorted[Math.min(sorted.length - 1, cursor + 1)];
    const span = b.timeS - a.timeS;
    const w = span > 1e-12 ? Math.max(0, Math.min(1, (t - a.timeS) / span)) : 0;
    const val = a.value + w * (b.value - a.value);
    y[i] = val;
    sum += val;
    sqSum += val * val;
    if (val < minV) minV = val;
    if (val > maxV) maxV = val;
  }

  const meanValue = sum / n;
  const rmsValue = Math.sqrt(sqSum / n);
  let acSq = 0;
  let winSum = 0;
  const yw = new Float64Array(n);
  for (let i = 0; i < n; i += 1) {
    const ac = y[i] - meanValue;
    acSq += ac * ac;
    const win = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (n - 1)));
    winSum += win;
    yw[i] = ac * win;
  }
  const acRmsValue = Math.sqrt(acSq / n);
  const scale = winSum > 0 ? 2 / winSum : 2 / n;
  const kMax = Math.floor(n / 2);
  const freqsHz: number[] = [];
  const amplitudes: number[] = [];
  const psd: number[] = [];
  let dominantFreqHz = 0;
  let dominantAmp = 0;
  const df = fs / n;

  for (let k = 1; k <= kMax; k += 1) {
    let re = 0;
    let im = 0;
    const angStep = (2 * Math.PI * k) / n;
    for (let j = 0; j < n; j += 1) {
      const ang = angStep * j;
      re += yw[j] * Math.cos(ang);
      im -= yw[j] * Math.sin(ang);
    }
    const amp = Math.hypot(re, im) * scale;
    const freq = k * df;
    const pVal = (0.5 * amp * amp) / Math.max(1e-9, df);
    freqsHz.push(freq);
    amplitudes.push(amp);
    psd.push(pVal);
    if (amp > dominantAmp) {
      dominantAmp = amp;
      dominantFreqHz = freq;
    }
  }

  return {
    sampleCount: n,
    sampleRateHz: fs,
    meanValue,
    rmsValue,
    acRmsValue,
    peakToPeak: maxV - minV,
    dominantFreqHz,
    dominantAmp,
    freqsHz,
    amplitudes,
    psd,
  };
}
