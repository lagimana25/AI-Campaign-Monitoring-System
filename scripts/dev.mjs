#!/usr/bin/env node
/**
 * Menjalankan seluruh layanan pengembangan dalam satu perintah:
 *   [ai]  FastAPI + scikit-learn (Isolation Forest) -> http://127.0.0.1:8001
 *   [api] FastAPI API lokal (SQLite)                -> http://127.0.0.1:8000
 *   [web] Vite + React                              -> http://127.0.0.1:5173
 *
 * Penggunaan:
 *   node scripts/dev.mjs          jalankan ketiga layanan
 *   node scripts/dev.mjs --check  hanya periksa prasyarat dan ketersediaan port
 *
 * Port dapat diubah lewat environment: AI_PORT, API_PORT, WEB_PORT.
 */
import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const IS_WIN = process.platform === 'win32';
const PYTHON = IS_WIN ? path.join(ROOT, '.venv', 'Scripts', 'python.exe') : path.join(ROOT, '.venv', 'bin', 'python');
const WEB_DIR = path.join(ROOT, 'apps', 'web');
const VITE_BIN = path.join(WEB_DIR, 'node_modules', 'vite', 'bin', 'vite.js');

const AI_PORT = Number(process.env.AI_PORT || 8001);
const API_PORT = Number(process.env.API_PORT || 8000);
const WEB_PORT = Number(process.env.WEB_PORT || 5173);
const AI_URL = `http://127.0.0.1:${AI_PORT}`;
const API_URL = `http://127.0.0.1:${API_PORT}`;
const WEB_URL = `http://127.0.0.1:${WEB_PORT}`;

const CHECK_ONLY = process.argv.includes('--check');
const RESET = '\x1b[0m';
const DIM = '\x1b[2m';

function fail(message) {
  console.error(`\n[dev] ${message}\n`);
  process.exit(1);
}

function isPortFree(port) {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.once('error', () => resolve(false));
    server.once('listening', () => {
      server.close(() => resolve(true));
    });
    server.listen(port, '127.0.0.1');
  });
}

async function probe(url) {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(1500) });
    return response.ok;
  } catch {
    return false;
  }
}

const baseEnv = {
  ...process.env,
  PYTHONUNBUFFERED: '1',
  PYTHONIOENCODING: 'utf-8',
  // Layanan API selalu diarahkan ke layanan AI yang dijalankan skrip ini.
  AI_SERVICE_URL: AI_URL,
  // Proxy Vite selalu diarahkan ke layanan API yang dijalankan skrip ini.
  VITE_PROXY_TARGET: API_URL,
};

const services = [
  {
    name: 'ai',
    label: 'ai ',
    color: '\x1b[36m',
    port: AI_PORT,
    cwd: path.join(ROOT, 'services', 'ai'),
    command: PYTHON,
    args: ['-m', 'uvicorn', 'ai_service.main:app', '--host', '127.0.0.1', '--port', String(AI_PORT)],
    healthUrl: `${AI_URL}/health`,
  },
  {
    name: 'api',
    label: 'api',
    color: '\x1b[32m',
    port: API_PORT,
    cwd: path.join(ROOT, 'services', 'api'),
    command: PYTHON,
    args: ['-m', 'uvicorn', 'api_service.main:app', '--host', '127.0.0.1', '--port', String(API_PORT)],
    healthUrl: `${API_URL}/api/health`,
  },
  {
    name: 'web',
    label: 'web',
    color: '\x1b[35m',
    port: WEB_PORT,
    cwd: WEB_DIR,
    command: process.execPath,
    // Jalankan Vite langsung lewat Node agar tidak bergantung pada shim .bin (aman di path dengan '&').
    args: [VITE_BIN, '--host', '127.0.0.1', '--port', String(WEB_PORT), '--strictPort'],
    healthUrl: `${WEB_URL}/`,
  },
];

/* ---------- Pemeriksaan prasyarat ---------- */

const problems = [];
if (!existsSync(PYTHON)) {
  problems.push('Virtual env Python belum tersedia (.venv). Jalankan: python scripts/bootstrap.py');
}
if (!existsSync(VITE_BIN)) {
  problems.push('Dependensi frontend belum terpasang (apps/web/node_modules). Jalankan: python scripts/bootstrap.py');
}
for (const service of services) {
  // eslint-disable-next-line no-await-in-loop
  const free = await isPortFree(service.port);
  if (!free) {
    problems.push(
      `Port ${service.port} untuk layanan ${service.name} sudah dipakai proses lain. Hentikan proses tersebut atau atur AI_PORT/API_PORT/WEB_PORT.`,
    );
  }
}

if (problems.length > 0) {
  fail(`Prasyarat belum terpenuhi:\n  - ${problems.join('\n  - ')}`);
}

if (CHECK_ONLY) {
  console.log('[dev] Prasyarat lengkap: .venv, dependensi frontend, dan port AI/API/Web tersedia.');
  console.log(`[dev] Rencana layanan: AI ${AI_URL} | API ${API_URL} | Web ${WEB_URL}`);
  process.exit(0);
}

/* ---------- Menjalankan layanan ---------- */

const children = [];
let shuttingDown = false;
let readyAnnounced = false;

function stopAll(code) {
  if (shuttingDown) return;
  shuttingDown = true;
  for (const child of children) {
    if (child.exitCode !== null || child.pid === undefined) continue;
    if (IS_WIN) {
      spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
    } else {
      child.kill('SIGTERM');
    }
  }
  process.exit(code);
}

process.on('SIGINT', () => {
  console.log('\n[dev] Menghentikan layanan...');
  stopAll(0);
});
process.on('SIGTERM', () => stopAll(0));

function pipeLines(stream, service, isError) {
  const reader = readline.createInterface({ input: stream });
  const dim = isError ? DIM : '';
  reader.on('line', (line) => {
    process.stdout.write(`${service.color}${service.label}${RESET} ${dim}${line}${RESET}\n`);
  });
}

console.log('[dev] Menjalankan layanan pengembangan AI Campaign Monitoring System...');

for (const service of services) {
  const child = spawn(service.command, service.args, {
    cwd: service.cwd,
    env: baseEnv,
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  children.push(child);
  pipeLines(child.stdout, service, false);
  pipeLines(child.stderr, service, true);

  child.on('error', (error) => {
    if (shuttingDown) return;
    console.error(`\n[dev] Gagal menjalankan layanan ${service.name}: ${error.message}`);
    stopAll(1);
  });

  child.on('exit', (code, signal) => {
    if (shuttingDown) return;
    console.error(`\n[dev] Layanan ${service.name} berhenti (kode=${code ?? 'null'}, sinyal=${signal ?? '-'}). Menghentikan layanan lain...`);
    stopAll(code && code !== 0 ? code : 1);
  });
}

async function announceWhenReady() {
  const deadline = Date.now() + 45_000;
  const pending = new Set(services.map((service) => service.name));
  while (!shuttingDown && pending.size > 0 && Date.now() < deadline) {
    for (const service of services) {
      if (!pending.has(service.name)) continue;
      // eslint-disable-next-line no-await-in-loop
      if (await probe(service.healthUrl)) {
        pending.delete(service.name);
        console.log(`${service.color}[dev]${RESET} ${service.name} siap di ${service.healthUrl}`);
      }
    }
    if (pending.size > 0) {
      // eslint-disable-next-line no-await-in-loop
      await new Promise((resolve) => setTimeout(resolve, 400));
    }
  }
  if (shuttingDown || readyAnnounced) return;
  if (pending.size > 0) {
    console.warn(`[dev] Layanan belum merespons dalam batas waktu: ${[...pending].join(', ')}. Periksa log di atas.`);
    return;
  }
  readyAnnounced = true;
  console.log('');
  console.log('[dev] Semua layanan siap:');
  console.log(`  Web  : ${WEB_URL}`);
  console.log(`  API  : ${API_URL}  (dokumentasi: ${API_URL}/api/docs)`);
  console.log(`  AI   : ${AI_URL}  (dokumentasi: ${AI_URL}/docs)`);
  console.log('  Akun : admin@monitor.local / Admin123!  |  staff@monitor.local / Staff123!');
  console.log('  Tekan Ctrl+C untuk menghentikan semua layanan.');
  console.log('');
}

announceWhenReady();
