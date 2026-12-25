import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import {
  analyzeRecords,
  type DetectorRecordInput,
} from '../src/lib/local/ai/detector.ts';
import {
  buildModelEvaluation,
  type ModelEvaluationReport,
} from '../src/lib/local/ai/evaluation.ts';

interface FakeWorkerState {
  context: {
    onmessage: ((event: { data: unknown }) => void) | null;
    postMessage: (data: unknown) => void;
  } | null;
  instance: {
    onmessage: ((event: { data: unknown }) => void) | null;
    onerror: ((event: { preventDefault: () => void }) => void) | null;
    onmessageerror: (() => void) | null;
    terminated: boolean;
  } | null;
  mode: 'ok' | 'crash';
  created: number;
}

const state: FakeWorkerState = {
  context: null,
  instance: null,
  mode: 'ok',
  created: 0,
};

let bridge: typeof import('../src/lib/local/ai/bridge.ts');

function makeRecords(
  days: number,
  options: { start?: string; anomalyIndex?: number } = {},
): DetectorRecordInput[] {
  const { start = '2026-01-01', anomalyIndex = -1 } = options;
  const records: DetectorRecordInput[] = [];
  for (let index = 0; index < days; index += 1) {
    const wave = 1 + ((index % 4) * 0.04 - 0.06);
    const isAnomaly = index === anomalyIndex;
    records.push({
      record_id: `rec-${index}`,
      date: new Date(Date.UTC(2026, 0, 1) + index * 86_400_000).toISOString().slice(0, 10),
      cost: isAnomaly ? 34_000_000 : Math.round(5_000_000 * wave * 100) / 100,
      impressions: Math.floor(40_000 * wave),
      clicks: Math.floor(900 * wave),
      conversions: isAnomaly ? 2 : Math.max(1, Math.round(30 * wave)),
    });
  }
  return records;
}

function tinyDataset() {
  const performance: Array<Record<string, string>> = [];
  for (let index = 0; index < 15; index += 1) {
    const wave = 1 + ((index % 4) * 0.04 - 0.06);
    const isAnomaly = index === 14;
    performance.push({
      campaign_id: 'c1',
      date: new Date(Date.UTC(2026, 0, 1) + index * 86_400_000).toISOString().slice(0, 10),
      cost: String(isAnomaly ? 34_000_000 : Math.round(5_000_000 * wave * 100) / 100),
      impressions: String(Math.floor(40_000 * wave)),
      clicks: String(Math.floor(900 * wave)),
      conversions: String(isAnomaly ? 2 : Math.max(1, Math.round(30 * wave))),
    });
  }
  return {
    campaigns: [{ id: 'c1', name: 'Kampanye Uji', channel: 'Google Ads' }],
    performance,
    ground_truth: [
      {
        campaign_id: 'c1',
        date: performance[14].date,
        anomaly_type: 'cost_spike_conv_drop',
        anomaly_label: 'Biaya naik, konversi turun',
      },
    ],
  };
}

describe('Web Worker AI dan bridge (jalur Worker + fallback)', () => {
  before(async () => {
    state.context = {
      onmessage: null,
      postMessage(data) {
        queueMicrotask(() => {
          state.instance?.onmessage?.({ data });
        });
      },
    };
    Object.defineProperty(globalThis, 'self', {
      value: state.context,
      configurable: true,
      writable: true,
    });
    await import('../src/lib/local/ai/worker.ts');

    class FakeWorker {
      onmessage: ((event: { data: unknown }) => void) | null = null;
      onerror: ((event: { preventDefault: () => void }) => void) | null = null;
      onmessageerror: (() => void) | null = null;
      terminated = false;

      constructor(_url: URL, _options?: { type?: string }) {
        state.created += 1;
        state.instance = this;
      }

      postMessage(message: unknown): void {
        if (state.mode === 'crash') {
          queueMicrotask(() => {
            this.onerror?.({ preventDefault() {} });
          });
          return;
        }
        queueMicrotask(() => {
          state.context?.onmessage?.({ data: message });
        });
      }

      terminate(): void {
        this.terminated = true;
      }
    }

    Object.defineProperty(globalThis, 'Worker', {
      value: FakeWorker,
      configurable: true,
      writable: true,
    });
    bridge = await import('../src/lib/local/ai/bridge.ts');
  });

  after(() => {
    delete (globalThis as Record<string, unknown>).Worker;
    delete (globalThis as Record<string, unknown>).self;
  });

  it('menjalankan analisis melalui Worker dan hasilnya sama dengan eksekusi langsung', async () => {
    const records = makeRecords(30, { anomalyIndex: 24 });
    const result = await bridge.analyzeInWorker(records);
    assert.ok(state.instance, 'Worker harus dibuat');
    assert.equal(state.created, 1);
    assert.equal(state.instance?.terminated, false);
    assert.deepEqual(result, analyzeRecords(records));
    assert.equal(result.status, 'analyzed');
    assert.ok(result.summary.anomalies_found >= 1);
    assert.ok(result.results.some((row) => row.is_anomaly));
  });

  it('meneruskan penolakan domain dari Worker sebagai error (bukan fallback)', async () => {
    const records = makeRecords(5);
    await assert.rejects(
      () => bridge.analyzeInWorker(records),
      (error: unknown) => {
        assert.ok(error instanceof Error);
        assert.equal(error.name, 'InsufficientDataError');
        assert.equal(
          error.message,
          'Data belum cukup: tersedia 5 hari, minimal 14 hari untuk analisis.',
        );
        return true;
      },
    );
    assert.equal(state.created, 1);
    assert.equal(state.instance?.terminated, false);

    // Error validasi input non-domain juga dipetakan dengan nama dari Worker.
    const bad = makeRecords(15);
    bad[0] = { ...bad[0], cost: -5 };
    await assert.rejects(
      () => bridge.analyzeInWorker(bad),
      (error: unknown) => {
        assert.ok(error instanceof Error);
        assert.equal(error.name, 'Error');
        assert.match(error.message, /Kolom 'cost' tidak boleh negatif\./);
        return true;
      },
    );
  });

  it('menjalankan evaluasi model melalui Worker', async () => {
    const dataset = tinyDataset();
    const remote = await bridge.evaluateInWorker(dataset);
    const direct = buildModelEvaluation(dataset);
    const normalize = (report: ModelEvaluationReport) => ({ ...report, generated_at: '' });
    assert.deepEqual(normalize(remote), normalize(direct));
    assert.equal(remote.dataset.records, 15);
    assert.equal(remote.overall.tp, 1);
    assert.equal(state.created, 1);
  });

  it('menjawab permintaan tidak dikenal dan error internal lewat pesan Worker', async () => {
    const context = state.context;
    assert.ok(context);
    const captured: unknown[] = [];
    const originalPost = context.postMessage;
    context.postMessage = (data: unknown) => {
      captured.push(data);
    };
    try {
      context.onmessage?.({ data: { id: 501, type: 'tidak-dikenal', payload: {} } });
      assert.deepEqual(captured[0], {
        id: 501,
        ok: false,
        error: { name: 'Error', message: 'Jenis permintaan analisis tidak dikenal.' },
      });
      captured.length = 0;
      context.onmessage?.({ data: { id: 502, type: 'analyze', payload: { records: [] } } });
      const failure = captured[0] as { id: number; ok: boolean; error: { name: string; message: string } };
      assert.equal(failure.id, 502);
      assert.equal(failure.ok, false);
      assert.equal(failure.error.name, 'InsufficientDataError');
    } finally {
      context.postMessage = originalPost;
    }
  });

  it('Worker crash memicu fallback eksekusi langsung dan tidak membuat Worker baru', async () => {
    state.mode = 'crash';
    const records = makeRecords(30, { anomalyIndex: 24 });
    const instanceBefore = state.instance;
    assert.ok(instanceBefore);
    const result = await bridge.analyzeInWorker(records);
    assert.deepEqual(result, analyzeRecords(records));
    assert.equal(instanceBefore?.terminated, true);
    assert.equal(state.created, 1);

    // Panggilan berikutnya langsung memakai fallback tanpa membuat Worker lagi.
    state.mode = 'ok';
    const evaluated = await bridge.evaluateInWorker(tinyDataset());
    assert.equal(evaluated.dataset.records, 15);
    assert.equal(state.created, 1);
  });
});
