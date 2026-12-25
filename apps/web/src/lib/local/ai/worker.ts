/** Web Worker untuk menjalankan Isolation Forest dan evaluasi model di luar thread UI. */
import { analyzeRecords, type DetectorRecordInput, type ModelConfig } from './detector.ts';
import { buildModelEvaluation } from './evaluation.ts';

type WorkerRequest =
  | {
      id: number;
      type: 'analyze';
      payload: { records: DetectorRecordInput[]; config?: Partial<ModelConfig> };
    }
  | {
      id: number;
      type: 'evaluate';
      payload: { rawDataset?: unknown; config?: Partial<ModelConfig> };
    };

const ctx = self as unknown as {
  onmessage: ((event: MessageEvent<WorkerRequest>) => void) | null;
  postMessage: (message: unknown) => void;
};

ctx.onmessage = (event) => {
  const message = event.data;
  try {
    let result: unknown;
    if (message.type === 'analyze') {
      result = analyzeRecords(message.payload.records, message.payload.config ?? {});
    } else if (message.type === 'evaluate') {
      result = buildModelEvaluation(message.payload.rawDataset, message.payload.config ?? {});
    } else {
      throw new Error('Jenis permintaan analisis tidak dikenal.');
    }
    ctx.postMessage({ id: message.id, ok: true, result });
  } catch (error) {
    const err = error as Error;
    ctx.postMessage({
      id: message.id,
      ok: false,
      error: { name: err?.name ?? 'Error', message: err?.message ?? 'Terjadi kesalahan pada mesin AI.' },
    });
  }
};
