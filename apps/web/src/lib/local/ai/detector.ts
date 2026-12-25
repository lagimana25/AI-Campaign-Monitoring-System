/**
 * Isolation Forest anomaly detector untuk AI Campaign Monitoring System.
 *
 * Port TypeScript setia dari `services/ai/ai_service/detector.py`:
 * 10 fitur (termasuk perubahan terhadap rata-rata 7 hari sebelumnya),
 * StandardScaler, Isolation Forest 100 estimator (`max_samples = min(256, n)`),
 * contamination 0.07 (dibatasi 0.05–0.10), random_state 42, ambang severity
 * kuantil 2% / 5%, alasan & rekomendasi berbahasa Indonesia.
 */

export const FEATURE_NAMES = [
  'cost',
  'impressions',
  'clicks',
  'conversions',
  'ctr',
  'cpc',
  'cpa',
  'cvr',
  'cost_change_pct',
  'conversions_change_pct',
] as const;

export type FeatureName = (typeof FEATURE_NAMES)[number];
export type FeatureVector = Record<FeatureName, number>;

export const FEATURE_LABELS: Record<FeatureName, string> = {
  cost: 'biaya',
  impressions: 'impresi',
  clicks: 'klik',
  conversions: 'konversi',
  ctr: 'CTR',
  cpc: 'CPC',
  cpa: 'CPA',
  cvr: 'conversion rate',
  cost_change_pct: 'biaya',
  conversions_change_pct: 'konversi',
};

const PERCENT_FEATURES = new Set<FeatureName>(['ctr', 'cvr', 'cost_change_pct', 'conversions_change_pct']);
const CURRENCY_FEATURES = new Set<FeatureName>(['cost', 'cpc', 'cpa']);
const CHANGE_FEATURES: FeatureName[] = ['cost_change_pct', 'conversions_change_pct'];
const EULER_GAMMA = 0.5772156649;

export const RECOMMENDATIONS: Record<string, string> = {
  cost_up_conversion_down: 'Periksa target audiens, bidding, dan efektivitas materi iklan.',
  low_ctr: 'Evaluasi materi kreatif dan relevansi pesan.',
  high_clicks_low_conversion: 'Periksa landing page dan alur pembelian.',
  cost_crash: 'Periksa apakah iklan berhenti tayang atau anggaran habis.',
  fallback:
    'Tinjau perubahan metrik utama dan bandingkan dengan aktivitas kampanye sebelum mengambil keputusan.',
};

const PATTERN_FEATURES: Record<string, FeatureName[]> = {
  cost_up_conversion_down: ['cost_change_pct', 'conversions_change_pct'],
  cost_crash: ['cost_change_pct', 'conversions_change_pct'],
  high_clicks_low_conversion: ['clicks', 'conversions_change_pct'],
  low_ctr: ['ctr', 'impressions'],
};

export class InsufficientDataError extends Error {
  readonly days: number;
  readonly minimum: number;

  constructor(days: number, minimum: number) {
    super(`Data belum cukup: tersedia ${days} hari, minimal ${minimum} hari untuk analisis.`);
    this.name = 'InsufficientDataError';
    this.days = days;
    this.minimum = minimum;
  }
}

export class TooManyRecordsError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TooManyRecordsError';
  }
}

export interface ModelConfig {
  n_estimators: number;
  contamination: number;
  random_state: number;
  min_days: number;
  max_rows: number;
}

export function createModelConfig(overrides: Partial<ModelConfig> = {}): ModelConfig {
  const contamination = Math.min(0.1, Math.max(0.05, Number(overrides.contamination ?? 0.07)));
  const config: ModelConfig = {
    n_estimators: overrides.n_estimators ?? 100,
    contamination,
    random_state: overrides.random_state ?? 42,
    min_days: overrides.min_days ?? 14,
    max_rows: overrides.max_rows ?? 5000,
  };
  if (config.min_days < 2) throw new Error('min_days minimal 2');
  if (config.n_estimators < 10) throw new Error('n_estimators minimal 10');
  if (config.max_rows < config.min_days) throw new Error('max_rows tidak boleh lebih kecil dari min_days');
  return config;
}

export interface DetectorRecordInput {
  record_id?: string;
  date: string;
  cost: number | string;
  impressions: number | string;
  clicks: number | string;
  conversions: number | string;
}

export interface DetectorResultRow {
  record_id: string;
  date: string;
  is_anomaly: boolean;
  anomaly_score: number;
  decision_score: number;
  severity: 'low' | 'medium' | 'high';
  reason: string;
  recommendation: string;
  top_features: FeatureName[];
  metrics: {
    cost: number;
    impressions: number;
    clicks: number;
    conversions: number;
    ctr: number;
    cpc: number;
    cpa: number;
    cvr: number;
    cost_change_pct: number;
    conversions_change_pct: number;
  };
}

export interface AnalyzeRecordsResponse {
  status: 'analyzed';
  model: {
    name: 'IsolationForest';
    library: 'scikit-learn';
    n_estimators: number;
    contamination: number;
    random_state: number;
    features: FeatureName[];
    scaling: 'StandardScaler';
    high_threshold: number;
    medium_threshold: number;
  };
  summary: {
    days_analyzed: number;
    records_analyzed: number;
    anomalies_found: number;
    by_severity: Record<'low' | 'medium' | 'high', number>;
    anomaly_rate: number;
  };
  results: DetectorResultRow[];
}

/* ---------- Utilitas angka (meniru round/format Python) ---------- */

export function roundTo(value: number, digits: number): number {
  const factor = 10 ** digits;
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

function fmtPct(value: number, digits = 1): string {
  return `${value.toFixed(digits).replace('.', ',')}%`;
}

function fmtCurrency(value: number): string {
  const rounded = Math.round(value);
  const sign = rounded < 0 ? '-' : '';
  const digits = String(Math.abs(rounded)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `Rp${sign}${digits}`;
}

/* ---------- Feature engineering ---------- */

interface Prepared {
  recordIds: string[];
  dates: string[];
  featureRows: FeatureVector[];
}

function asFloat(record: Record<string, unknown>, key: string): number {
  const value = record[key];
  if (value === undefined || value === null) {
    throw new Error(`Kolom '${key}' wajib diisi.`);
  }
  if (typeof value === 'boolean') {
    throw new Error(`Kolom '${key}' harus berupa angka.`);
  }
  const number = typeof value === 'number' ? value : typeof value === 'string' && value.trim() !== '' ? Number(value) : Number.NaN;
  if (!Number.isFinite(number)) {
    throw new Error(`Kolom '${key}' harus berupa angka.`);
  }
  return number;
}

function parseIsoDateParts(value: string): [number, number, number] | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    return null;
  }
  return [year, month, day];
}

function dayNumber(iso: string): number {
  const parts = parseIsoDateParts(iso);
  if (!parts) return Number.NaN;
  return Date.UTC(parts[0], parts[1] - 1, parts[2]) / 86_400_000;
}

function prepareRecords(records: DetectorRecordInput[]): Prepared {
  if (!records || records.length === 0) {
    throw new InsufficientDataError(0, 1);
  }
  const parsed: Array<{ rawDate: string; index: number; record: DetectorRecordInput }> = [];
  records.forEach((rec, idx) => {
    const rawDate = String((rec as unknown as Record<string, unknown>).date ?? '').trim();
    if (!parseIsoDateParts(rawDate)) {
      throw new Error(`Tanggal tidak valid pada baris ${idx + 1}: '${rawDate}'.`);
    }
    parsed.push({ rawDate, index: idx, record: rec });
  });
  parsed.sort((a, b) => {
    if (a.rawDate !== b.rawDate) return a.rawDate < b.rawDate ? -1 : 1;
    return a.index - b.index;
  });

  const n = parsed.length;
  const costs = new Array<number>(n);
  const impressions = new Array<number>(n);
  const clicks = new Array<number>(n);
  const conversions = new Array<number>(n);

  for (let i = 0; i < n; i += 1) {
    const rec = parsed[i].record as unknown as Record<string, unknown>;
    const cost = asFloat(rec, 'cost');
    const impr = asFloat(rec, 'impressions');
    const clk = asFloat(rec, 'clicks');
    const conv = asFloat(rec, 'conversions');
    const values: Array<[string, number]> = [
      ['cost', cost],
      ['impressions', impr],
      ['clicks', clk],
      ['conversions', conv],
    ];
    for (const [key, value] of values) {
      if (value < 0) throw new Error(`Kolom '${key}' tidak boleh negatif.`);
    }
    if (clk > impr) throw new Error('Jumlah klik tidak boleh melebihi impresi.');
    if (impr !== Math.trunc(impr) || clk !== Math.trunc(clk) || conv !== Math.trunc(conv)) {
      throw new Error('Impresi, klik, dan konversi harus berupa bilangan bulat.');
    }
    costs[i] = cost;
    impressions[i] = impr;
    clicks[i] = clk;
    conversions[i] = conv;
  }

  const days = parsed.map((item) => dayNumber(item.rawDate));
  const costChange = new Array<number>(n).fill(0);
  const conversionsChange = new Array<number>(n).fill(0);
  let left = 0;
  for (let i = 0; i < n; i += 1) {
    while (left < i && days[i] - days[left] > 7) left += 1;
    let sumCost = 0;
    let sumConv = 0;
    let count = 0;
    for (let j = left; j < i; j += 1) {
      if (days[j] < days[i]) {
        sumCost += costs[j];
        sumConv += conversions[j];
        count += 1;
      }
    }
    if (count > 0) {
      const prevCost = sumCost / count;
      const prevConv = sumConv / count;
      if (prevCost > 0) costChange[i] = ((costs[i] - prevCost) / prevCost) * 100;
      if (prevConv > 0) conversionsChange[i] = ((conversions[i] - prevConv) / prevConv) * 100;
    }
  }

  const featureRows: FeatureVector[] = [];
  for (let i = 0; i < n; i += 1) {
    const cost = costs[i];
    const impr = impressions[i];
    const clk = clicks[i];
    const conv = conversions[i];
    featureRows.push({
      cost,
      impressions: impr,
      clicks: clk,
      conversions: conv,
      ctr: impr > 0 ? clk / impr : 0,
      cpc: clk > 0 ? cost / clk : 0,
      cpa: conv > 0 ? cost / conv : 0,
      cvr: clk > 0 ? conv / clk : 0,
      cost_change_pct: costChange[i],
      conversions_change_pct: conversionsChange[i],
    });
  }

  return {
    recordIds: parsed.map((item, i) => {
      const raw = (item.record as unknown as Record<string, unknown>).record_id;
      return raw ? String(raw) : `row-${i}`;
    }),
    dates: parsed.map((item) => item.rawDate),
    featureRows,
  };
}

/* ---------- StandardScaler ---------- */

function fitStandardScaler(X: number[][]): { mean: number[]; scale: number[] } {
  const n = X.length;
  const features = X[0].length;
  const mean = new Array<number>(features).fill(0);
  const scale = new Array<number>(features).fill(1);
  for (let j = 0; j < features; j += 1) {
    let sum = 0;
    for (let i = 0; i < n; i += 1) sum += X[i][j];
    const avg = sum / n;
    mean[j] = avg;
    let variance = 0;
    for (let i = 0; i < n; i += 1) {
      const diff = X[i][j] - avg;
      variance += diff * diff;
    }
    variance /= n;
    const std = Math.sqrt(variance);
    scale[j] = std === 0 ? 1 : std;
  }
  return { mean, scale };
}

/* ---------- PRNG deterministik ---------- */

function createRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* ---------- Isolation Forest ---------- */

interface ITreeNode {
  feature: number;
  threshold: number;
  left: ITreeNode | null;
  right: ITreeNode | null;
  size: number;
}

function isLeaf(node: ITreeNode): boolean {
  return node.left === null || node.right === null;
}

export function averagePathLength(n: number): number {
  if (n <= 1) return 0;
  if (n === 2) return 1;
  return 2 * (Math.log(n - 1) + EULER_GAMMA) - (2 * (n - 1)) / n;
}

function buildTree(
  indices: number[],
  depth: number,
  maxDepth: number,
  X: number[][],
  rng: () => number,
  features: number,
): ITreeNode {
  const size = indices.length;
  if (depth >= maxDepth || size <= 1) {
    return { feature: -1, threshold: 0, left: null, right: null, size };
  }
  let chosenFeature = -1;
  let lo = 0;
  let hi = 0;
  const start = Math.floor(rng() * features);
  for (let k = 0; k < features; k += 1) {
    const f = (start + k) % features;
    let min = Infinity;
    let max = -Infinity;
    for (const idx of indices) {
      const value = X[idx][f];
      if (value < min) min = value;
      if (value > max) max = value;
    }
    if (min < max) {
      chosenFeature = f;
      lo = min;
      hi = max;
      break;
    }
  }
  if (chosenFeature === -1) {
    return { feature: -1, threshold: 0, left: null, right: null, size };
  }
  const threshold = lo + rng() * (hi - lo);
  const leftIndices: number[] = [];
  const rightIndices: number[] = [];
  for (const idx of indices) {
    if (X[idx][chosenFeature] <= threshold) leftIndices.push(idx);
    else rightIndices.push(idx);
  }
  return {
    feature: chosenFeature,
    threshold,
    left: buildTree(leftIndices, depth + 1, maxDepth, X, rng, features),
    right: buildTree(rightIndices, depth + 1, maxDepth, X, rng, features),
    size,
  };
}

function pathLength(node: ITreeNode, row: number[]): number {
  let depth = 0;
  let current = node;
  while (current.left !== null && current.right !== null) {
    current = row[current.feature] <= current.threshold ? current.left : current.right;
    depth += 1;
  }
  return depth + averagePathLength(current.size);
}

interface IsolationForestFit {
  scores: number[];
}

function fitIsolationForest(
  X: number[][],
  config: ModelConfig,
): IsolationForestFit {
  const n = X.length;
  const features = X[0].length;
  const maxSamples = Math.min(256, n);
  const maxDepth = Math.ceil(Math.log2(Math.max(maxSamples, 2)));
  const rng = createRng(config.random_state);

  const trees: ITreeNode[] = [];
  for (let t = 0; t < config.n_estimators; t += 1) {
    let indices: number[];
    if (maxSamples < n) {
      const pool = Array.from({ length: n }, (_, i) => i);
      for (let i = 0; i < maxSamples; i += 1) {
        const j = i + Math.floor(rng() * (n - i));
        const tmp = pool[i];
        pool[i] = pool[j];
        pool[j] = tmp;
      }
      indices = pool.slice(0, maxSamples);
    } else {
      indices = Array.from({ length: n }, (_, i) => i);
    }
    trees.push(buildTree(indices, 0, maxDepth, X, rng, features));
  }

  const normalizer = averagePathLength(maxSamples);
  const scores = X.map((row) => {
    let total = 0;
    for (const tree of trees) total += pathLength(tree, row);
    const meanDepth = total / trees.length;
    const anomalyScore = Math.pow(2, -meanDepth / (normalizer || 1));
    return -anomalyScore;
  });
  return { scores };
}

function quantileLinear(sortedAsc: number[], q: number): number {
  const n = sortedAsc.length;
  if (n === 0) return 0;
  const pos = q * (n - 1);
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  const frac = pos - lo;
  return sortedAsc[lo] + (sortedAsc[hi] - sortedAsc[lo]) * frac;
}

/* ---------- Alasan & rekomendasi ---------- */

function relativeClause(name: FeatureName, value: number, mean: number): string | null {
  if (mean <= 0) return null;
  const ratio = (value - mean) / mean;
  if (Math.abs(ratio) < 0.02) return null;
  const direction = ratio > 0 ? 'naik' : 'turun';
  const pct = `${(Math.abs(ratio) * 100).toFixed(0)}%`;
  const label = FEATURE_LABELS[name];
  let text = `${label} ${direction} ${pct} dari rata-rata historis`;
  if (PERCENT_FEATURES.has(name)) {
    text += ` (${fmtPct(mean * 100)} → ${fmtPct(value * 100)})`;
  } else if (CURRENCY_FEATURES.has(name)) {
    text += ` (${fmtCurrency(mean)} → ${fmtCurrency(value)})`;
  }
  return text;
}

function changeClause(name: FeatureName, value: number): string | null {
  if (Math.abs(value) < 1) return null;
  const direction = value > 0 ? 'naik' : 'turun';
  const label = name === 'cost_change_pct' ? 'biaya' : 'konversi';
  return `${label} ${direction} ${Math.abs(value).toFixed(0)}%`;
}

function capitalize(text: string): string {
  return text.slice(0, 1).toUpperCase() + text.slice(1);
}

function featurePhrase(
  name: FeatureName,
  featureRow: FeatureVector,
  references: FeatureVector,
): { text: string; kind: 'change' | 'relative' } {
  if (CHANGE_FEATURES.includes(name)) {
    const text = changeClause(name, featureRow[name]);
    if (text !== null) return { text, kind: 'change' };
    const rawName: FeatureName = name === 'cost_change_pct' ? 'cost' : 'conversions';
    const fallback = relativeClause(rawName, featureRow[rawName], references[rawName]);
    if (fallback) return { text: fallback, kind: 'relative' };
    return { text: `${FEATURE_LABELS[name]} relatif stabil`, kind: 'relative' };
  }
  const text = relativeClause(name, featureRow[name], references[name]);
  if (text === null) return { text: `${FEATURE_LABELS[name]} relatif stabil`, kind: 'relative' };
  return { text, kind: 'relative' };
}

function composeSentence(phrases: Array<{ text: string; kind: 'change' | 'relative' }>): string {
  if (phrases.length === 0) return 'Pola metrik menyimpang dari kebiasaan historis.';
  const withSuffix = (text: string, kind: 'change' | 'relative') =>
    kind === 'change' ? `${text} dibanding rata-rata 7 hari sebelumnya` : text;
  let sentence: string;
  if (phrases.length === 1) {
    sentence = withSuffix(phrases[0].text, phrases[0].kind);
  } else {
    const { text: t1, kind: k1 } = phrases[0];
    const { text: t2, kind: k2 } = phrases[1];
    if (k1 === 'change' && k2 === 'change') {
      sentence = `${t1} dan ${t2} dibanding rata-rata 7 hari sebelumnya`;
    } else if (k1 === 'relative' && k2 === 'relative') {
      sentence = `${t1} dan ${t2}`;
    } else {
      sentence = `${withSuffix(t1, k1)}, sedangkan ${withSuffix(t2, k2)}`;
    }
  }
  return `${capitalize(sentence)}.`;
}

export function detectPattern(
  featureRow: FeatureVector,
  zRow: number[],
  featureMeans: number[],
): string {
  const z = {} as Record<FeatureName, number>;
  FEATURE_NAMES.forEach((name, j) => {
    z[name] = zRow[j];
  });
  const meanCost = featureMeans[FEATURE_NAMES.indexOf('cost')];
  const meanCtr = featureMeans[FEATURE_NAMES.indexOf('ctr')];
  const costChange = featureRow.cost_change_pct;
  const convChange = featureRow.conversions_change_pct;
  const costRatio = meanCost > 0 ? (featureRow.cost - meanCost) / meanCost : 0;
  const ctrRatio = meanCtr > 0 ? (featureRow.ctr - meanCtr) / meanCtr : 0;

  if (
    (costChange > 20 && convChange < -10) ||
    (z.cost_change_pct > 1.2 && z.conversions_change_pct < -0.8)
  ) {
    return 'cost_up_conversion_down';
  }
  if (costChange < -45 || (costChange < -30 && costRatio < -0.45)) {
    return 'cost_crash';
  }
  if (
    (z.clicks > 0.6 && z.conversions < -0.6) ||
    (z.ctr > 0.5 && z.cvr < -0.7)
  ) {
    return 'high_clicks_low_conversion';
  }
  if ((z.impressions > 0.5 && z.ctr < -0.7) || (z.ctr < -0.9 && ctrRatio < -0.2)) {
    return 'low_ctr';
  }
  return 'fallback';
}

export function buildReason(
  featureRow: FeatureVector,
  zRow: number[],
  references: FeatureVector,
  pattern: string,
): { reason: string; topFeatures: FeatureName[] } {
  const zAbs = {} as Record<FeatureName, number>;
  FEATURE_NAMES.forEach((name, j) => {
    zAbs[name] = Math.abs(zRow[j]);
  });
  let names: FeatureName[];
  if (pattern in PATTERN_FEATURES) {
    names = [...PATTERN_FEATURES[pattern]];
  } else {
    const ranked = [...FEATURE_NAMES].sort((a, b) => zAbs[b] - zAbs[a]);
    names = [];
    for (const name of ranked) {
      if (CHANGE_FEATURES.includes(name) && zAbs[name] < 0.75) continue;
      names.push(name);
      if (names.length === 2) break;
    }
    if (names.length === 0) names = ranked.slice(0, 2);
  }
  const phrases = names.map((name) => featurePhrase(name, featureRow, references));
  return { reason: composeSentence(phrases), topFeatures: names };
}

export function chooseRecommendation(pattern: string): string {
  return RECOMMENDATIONS[pattern] ?? RECOMMENDATIONS.fallback;
}

function roundMetrics(row: FeatureVector): DetectorResultRow['metrics'] {
  return {
    cost: roundTo(row.cost, 2),
    impressions: Math.trunc(row.impressions),
    clicks: Math.trunc(row.clicks),
    conversions: Math.trunc(row.conversions),
    ctr: roundTo(row.ctr, 6),
    cpc: roundTo(row.cpc, 2),
    cpa: roundTo(row.cpa, 2),
    cvr: roundTo(row.cvr, 6),
    cost_change_pct: roundTo(row.cost_change_pct, 2),
    conversions_change_pct: roundTo(row.conversions_change_pct, 2),
  };
}

export function analyzeRecords(
  records: DetectorRecordInput[],
  configOverride: Partial<ModelConfig> = {},
): AnalyzeRecordsResponse {
  const cfg = createModelConfig(configOverride);
  const prepared = prepareRecords(records);
  const n = prepared.recordIds.length;
  const uniqueDays = new Set(prepared.dates).size;
  if (uniqueDays < cfg.min_days) {
    throw new InsufficientDataError(uniqueDays, cfg.min_days);
  }
  if (n > cfg.max_rows) {
    throw new TooManyRecordsError(`Jumlah baris ${n} melebihi batas ${cfg.max_rows}.`);
  }

  const featureRows = prepared.featureRows;
  const X = featureRows.map((row) => FEATURE_NAMES.map((name) => row[name]));
  const { mean, scale } = fitStandardScaler(X);
  const XScaled = X.map((row) => row.map((value, j) => (value - mean[j]) / scale[j]));
  const { scores } = fitIsolationForest(XScaled, cfg);

  const sortedScores = [...scores].sort((a, b) => a - b);
  const offset = quantileLinear(sortedScores, cfg.contamination);
  const highThreshold = quantileLinear(sortedScores, 0.02);
  const mediumThreshold = quantileLinear(sortedScores, 0.05);

  const references = {} as FeatureVector;
  FEATURE_NAMES.forEach((name, j) => {
    references[name] = mean[j];
  });

  const results: DetectorResultRow[] = [];
  const bySeverity: Record<'low' | 'medium' | 'high', number> = { low: 0, medium: 0, high: 0 };
  let anomalyCount = 0;

  for (let i = 0; i < n; i += 1) {
    const score = scores[i];
    const isAnomaly = score < offset;
    let severity: 'low' | 'medium' | 'high' = 'low';
    let reason: string;
    let recommendation: string;
    let topFeatures: FeatureName[];
    if (isAnomaly) {
      anomalyCount += 1;
      if (score <= highThreshold) severity = 'high';
      else if (score <= mediumThreshold) severity = 'medium';
      else severity = 'low';
      const pattern = detectPattern(featureRows[i], XScaled[i], mean);
      const built = buildReason(featureRows[i], XScaled[i], references, pattern);
      reason = built.reason;
      topFeatures = built.topFeatures;
      recommendation = chooseRecommendation(pattern);
      bySeverity[severity] += 1;
    } else {
      reason = 'Pola performa masih dalam rentang normal.';
      recommendation = 'Tidak diperlukan tindakan khusus; lanjutkan pemantauan rutin.';
      topFeatures = [];
    }
    results.push({
      record_id: prepared.recordIds[i],
      date: prepared.dates[i],
      is_anomaly: isAnomaly,
      anomaly_score: roundTo(score, 6),
      decision_score: roundTo(score - offset, 6),
      severity,
      reason,
      recommendation,
      top_features: topFeatures,
      metrics: roundMetrics(featureRows[i]),
    });
  }

  return {
    status: 'analyzed',
    model: {
      name: 'IsolationForest',
      library: 'scikit-learn',
      n_estimators: cfg.n_estimators,
      contamination: cfg.contamination,
      random_state: cfg.random_state,
      features: [...FEATURE_NAMES],
      scaling: 'StandardScaler',
      high_threshold: roundTo(highThreshold, 6),
      medium_threshold: roundTo(mediumThreshold, 6),
    },
    summary: {
      days_analyzed: uniqueDays,
      records_analyzed: n,
      anomalies_found: anomalyCount,
      by_severity: bySeverity,
      anomaly_rate: n ? roundTo(anomalyCount / n, 4) : 0,
    },
    results,
  };
}

/* ---------- Evaluasi prediksi ---------- */

export interface PredictionMetrics {
  tp: number;
  fp: number;
  fn: number;
  tn: number;
  precision: number;
  recall: number;
  f1: number;
  support: number;
}

export function evaluatePredictions(
  truthDates: string[],
  predictions: Array<{ date: string; is_anomaly: boolean }>,
): PredictionMetrics {
  const truth = new Set(truthDates.map((d) => String(d)));
  const predMap = new Map(predictions.map((p) => [String(p.date), Boolean(p.is_anomaly)]));
  let tp = 0;
  let fn = 0;
  let fp = 0;
  let tn = 0;
  for (const date of truth) {
    if (predMap.get(date) ?? false) tp += 1;
    else fn += 1;
  }
  for (const [date, flagged] of predMap.entries()) {
    if (flagged && !truth.has(date)) fp += 1;
    else if (!flagged && !truth.has(date)) tn += 1;
  }
  const precision = tp + fp ? tp / (tp + fp) : 0;
  const recall = tp + fn ? tp / (tp + fn) : 0;
  const f1 = precision + recall ? (2 * precision * recall) / (precision + recall) : 0;
  return {
    tp,
    fp,
    fn,
    tn,
    precision: roundTo(precision, 4),
    recall: roundTo(recall, 4),
    f1: roundTo(f1, 4),
    support: truth.size,
  };
}
