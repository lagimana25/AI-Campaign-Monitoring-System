/**
 * Jembatan pemanggilan mesin AI.
 *
 * Di browser, analisis dan evaluasi model dijalankan di Web Worker agar thread UI
 * tetap responsif. Bila `Worker` tidak tersedia (mis. pengujian Node) atau gagal
 * dimuat, pemanggilan otomatis jatuh ke eksekusi langsung di thread yang sama.
 */
import {
  analyzeRecords,
  type AnalyzeRecordsResponse,
  type DetectorRecordInput,
  type ModelConfig,
} from './detector.ts';
import { buildModelEvaluation, type ModelEvaluationReport } from './evaluation.ts';

class WorkerBrokenError extends Error {}

class RemoteDetectorError extends Error {
  readonly remoteName: string;

  constructor(name: string, message: string) {
    super(message);
    this.name = name;
    this.remoteName = name;
  }
}

type WorkerRequest =
  | { type: 'analyze'; payload: { records: DetectorRecordInput[]; config?: Partial<ModelConfig> } }
  | { type: 'evaluate'; payload: { rawDataset?: unknown; config?: Partial<ModelConfig> } };

interface WorkerResponse {
  id: number;
  ok: boolean;
  result?: unknown;
  error?: { name?: string; message?: string };
}

interface PendingCall {
  resolve: (value: unknown) => void;
  reject: (reason: unknown) => void;
}

let worker: Worker | null = null;
let workerFailed = false;
let nextRequestId = 1;
const pendingCalls = new Map<number, PendingCall>();

function failWorker(): void {
  if (worker) {
    try {
      worker.terminate();
    } catch {
      // abaikan
    }
  }
  worker = null;
  workerFailed = true;
  const waiting = [...pendingCalls.values()];
  pendingCalls.clear();
  for (const call of waiting) call.reject(new WorkerBrokenError('Worker AI tidak dapat dijalankan.'));
}

function getWorker(): Worker | null {
  if (workerFailed) return null;
  if (worker) return worker;
  if (typeof Worker === 'undefined') {
    workerFailed = true;
    return null;
  }
  try {
    const instance = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
    instance.onmessage = (event: MessageEvent<WorkerResponse>) => {
      const data = event.data;
      if (!data || typeof data.id !== 'number') return;
      const call = pendingCalls.get(data.id);
      if (!call) return;
      pendingCalls.delete(data.id);
      if (data.ok) {
        call.resolve(data.result);
      } else {
        call.reject(
          new RemoteDetectorError(
            data.error?.name ?? 'Error',
            data.error?.message ?? 'Terjadi kesalahan pada mesin AI.',
          ),
        );
      }
    };
    instance.onerror = (event) => {
      event.preventDefault();
      failWorker();
    };
    instance.onmessageerror = () => failWorker();
    worker = instance;
    return instance;
  } catch {
    workerFailed = true;
    return null;
  }
}

function callWorker<T>(request: WorkerRequest): Promise<T> {
  const instance = getWorker();
  if (!instance) return Promise.reject(new WorkerBrokenError('Worker AI tidak tersedia.'));
  const id = nextRequestId;
  nextRequestId += 1;
  return new Promise<T>((resolve, reject) => {
    pendingCalls.set(id, { resolve: resolve as (value: unknown) => void, reject });
    try {
      instance.postMessage({ id, ...request });
    } catch (error) {
      pendingCalls.delete(id);
      reject(error instanceof Error ? error : new WorkerBrokenError('Gagal mengirim tugas ke Worker AI.'));
    }
  });
}

export async function analyzeInWorker(
  records: DetectorRecordInput[],
  config?: Partial<ModelConfig>,
): Promise<AnalyzeRecordsResponse> {
  try {
    return await callWorker<AnalyzeRecordsResponse>({
      type: 'analyze',
      payload: { records, config },
    });
  } catch (error) {
    if (error instanceof WorkerBrokenError) {
      return analyzeRecords(records, config ?? {});
    }
    if (error instanceof RemoteDetectorError) {
      const failure = new Error(error.message);
      failure.name = error.remoteName;
      throw failure;
    }
    throw error;
  }
}

export async function evaluateInWorker(
  rawDataset?: unknown,
  config?: Partial<ModelConfig>,
): Promise<ModelEvaluationReport> {
  try {
    return await callWorker<ModelEvaluationReport>({
      type: 'evaluate',
      payload: { rawDataset, config },
    });
  } catch (error) {
    if (error instanceof WorkerBrokenError) {
      return buildModelEvaluation(rawDataset, config ?? {});
    }
    if (error instanceof RemoteDetectorError) {
      const failure = new Error(error.message);
      failure.name = error.remoteName;
      throw failure;
    }
    throw error;
  }
}
