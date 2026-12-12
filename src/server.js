import http from 'node:http';
import fs from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DeviceStore } from './storage/store.js';
import { createAdapterRegistry } from './adapters/registry.js';
import { isValidCommand } from './core/commands.js';
import { scanNetwork, getLocalLanAddresses, probeHostPorts } from './discovery/ssdp-mdns.js';
import { encodeIrCommand, IR_PROFILES } from './ir/encoder.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = existsSync(path.resolve(__dirname, '../public'))
  ? path.resolve(__dirname, '../public')
  : path.resolve(process.cwd(), 'public');
const BRANDS_PATH = existsSync(path.resolve(__dirname, './data/tv-brands.json'))
  ? path.resolve(__dirname, './data/tv-brands.json')
  : path.resolve(process.cwd(), 'src/data/tv-brands.json');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webmanifest': 'application/manifest+json'
};

async function readJsonBody(req) {
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) {
    return req.body;
  }
  if (typeof req.body === 'string') {
    return req.body.trim() ? JSON.parse(req.body) : {};
  }
  const chunks = [];
  for await (const chunk of req) {
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    const err = new Error('JSON inválido en el cuerpo de la solicitud.');
    err.statusCode = 400;
    throw err;
  }
}

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Private-Network': 'true',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Access-Control-Request-Private-Network'
  });
  res.end(body);
}

export async function createAppServer({ storePath } = {}) {
  const store = new DeviceStore(storePath);
  await store.init();
  const adapters = createAdapterRegistry({ store });
  const brandsRaw = await fs.readFile(BRANDS_PATH, 'utf8');
  const brands = JSON.parse(brandsRaw);

  const sseClients = new Set();

  function broadcastEvent(type, data) {
    const payload = `event: ${type}\ndata: ${JSON.stringify({ type, timestamp: new Date().toISOString(), ...data })}\n\n`;
    for (const client of sseClients) {
      try {
        client.write(payload);
      } catch {
        sseClients.delete(client);
      }
    }
  }

  async function executeDeviceCommand(device, command, { fallbackIr = false } = {}) {
    const adapter = adapters.get(device.protocol);
    if (!adapter) {
      throw new Error(`Protocolo no soportado: ${device.protocol}`);
    }

    try {
      const result = await adapter.sendCommand(device, command);
      broadcastEvent('telemetry', {
        level: 'ok',
        deviceId: device.id,
        deviceName: device.name,
        protocol: device.protocol,
        command,
        detail: result.detail
      });
      return result;
    } catch (primaryError) {
      if (fallbackIr && device.protocol !== 'ir-bridge' && device.irProfile) {
        const irAdapter = adapters.get('ir-bridge');
        const irResult = await irAdapter.sendCommand(device, command);
        broadcastEvent('telemetry', {
          level: 'warn',
          deviceId: device.id,
          deviceName: device.name,
          protocol: 'ir-bridge',
          command,
          detail: `Fallback IR tras fallo de ${device.protocol}: ${irResult.detail}`
        });
        return { ...irResult, fallbackUsed: true, primaryError: primaryError.message };
      }
      broadcastEvent('telemetry', {
        level: 'error',
        deviceId: device.id,
        deviceName: device.name,
        protocol: device.protocol,
        command,
        detail: primaryError.message
      });
      throw primaryError;
    }
  }

  const requestHandler = async (req, res) => {
    const reqUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    const pathname = reqUrl.pathname;

    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Private-Network': 'true',
        'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, Access-Control-Request-Private-Network'
      });
      return res.end();
    }

    try {
      // SSE stream (disabled in serverless runtimes)
      if (req.method === 'GET' && pathname === '/api/events') {
        if (process.env.VERCEL) {
          return sendJson(res, 200, { sseSupported: false, runtime: 'vercel-serverless' });
        }
        res.writeHead(200, {
          'Content-Type': 'text/event-stream',
          'Cache-Control': 'no-cache',
          Connection: 'keep-alive',
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Private-Network': 'true'
        });
        res.write(`event: connected\ndata: ${JSON.stringify({ app: 'Control Universal' })}\n\n`);
        sseClients.add(res);
        req.on('close', () => sseClients.delete(res));
        return;
      }

      if (req.method === 'GET' && pathname === '/api/health') {
        return sendJson(res, 200, {
          ok: true,
          app: 'Control Universal',
          runtime: process.env.VERCEL ? 'vercel-serverless' : 'local-bridge',
          protocols: adapters.list(),
          lanAddresses: process.env.VERCEL ? [] : getLocalLanAddresses()
        });
      }

      if (req.method === 'GET' && pathname === '/api/brands') {
        return sendJson(res, 200, {
          brands,
          irProfiles: Object.keys(IR_PROFILES)
        });
      }

      if (req.method === 'GET' && pathname === '/api/devices') {
        return sendJson(res, 200, {
          devices: store.listDevices(),
          activeDeviceId: store.getSettings().activeDeviceId,
          irHubs: store.listIrHubs(),
          macros: store.listMacros()
        });
      }

      if (req.method === 'POST' && pathname === '/api/devices') {
        const body = await readJsonBody(req);
        const device = await store.upsertDevice(body);
        broadcastEvent('devices', { action: 'upsert', device });
        return sendJson(res, 201, { device, activeDeviceId: store.getSettings().activeDeviceId });
      }

      const deviceMatch = pathname.match(/^\/api\/devices\/([^/]+)(?:\/([^/]+))?$/);
      if (deviceMatch) {
        const deviceId = decodeURIComponent(deviceMatch[1]);
        const action = deviceMatch[2] || '';
        const device = store.getDevice(deviceId);

        if (!device) {
          return sendJson(res, 404, { error: 'Televisor no encontrado.' });
        }

        if (req.method === 'DELETE' && !action) {
          await store.removeDevice(deviceId);
          broadcastEvent('devices', { action: 'delete', deviceId });
          return sendJson(res, 200, { deleted: true, activeDeviceId: store.getSettings().activeDeviceId });
        }

        if (req.method === 'POST' && action === 'activate') {
          const settings = await store.setActiveDevice(deviceId);
          return sendJson(res, 200, { activeDeviceId: settings.activeDeviceId, device });
        }

        if (req.method === 'GET' && action === 'status') {
          const adapter = adapters.get(device.protocol);
          const status = adapter ? await adapter.getStatus(device) : { online: false };
          return sendJson(res, 200, { deviceId, ...status });
        }

        if (req.method === 'POST' && action === 'pair') {
          const body = await readJsonBody(req);
          const adapter = adapters.get(device.protocol);
          if (!adapter) return sendJson(res, 400, { error: `Protocolo inválido: ${device.protocol}` });
          const result = await adapter.pair(device, body);
          broadcastEvent('telemetry', {
            level: result.paired ? 'ok' : 'info',
            deviceId: device.id,
            deviceName: device.name,
            protocol: device.protocol,
            command: 'PAIR',
            detail: result.message
          });
          return sendJson(res, 200, { ...result, device: store.getDevice(deviceId) });
        }

        if (req.method === 'POST' && action === 'command') {
          const body = await readJsonBody(req);
          if (!isValidCommand(body.command)) {
            return sendJson(res, 400, { error: `Comando no válido: ${body.command}` });
          }
          const result = await executeDeviceCommand(device, body.command, { fallbackIr: Boolean(body.fallbackIr) });
          return sendJson(res, 200, result);
        }

        if (req.method === 'POST' && action === 'text') {
          const body = await readJsonBody(req);
          if (typeof body.text !== 'string' || body.text.length === 0) {
            return sendJson(res, 400, { error: 'El campo "text" es obligatorio.' });
          }
          const adapter = adapters.get(device.protocol);
          const result = await adapter.sendText(device, body.text);
          broadcastEvent('telemetry', {
            level: 'ok',
            deviceId: device.id,
            deviceName: device.name,
            protocol: device.protocol,
            command: 'TEXT_INPUT',
            detail: result.detail
          });
          return sendJson(res, 200, result);
        }

        if (req.method === 'POST' && action === 'app') {
          const body = await readJsonBody(req);
          if (!body.appId) {
            return sendJson(res, 400, { error: 'El campo "appId" es obligatorio.' });
          }
          const adapter = adapters.get(device.protocol);
          const result = await adapter.launchApp(device, String(body.appId));
          broadcastEvent('telemetry', {
            level: 'ok',
            deviceId: device.id,
            deviceName: device.name,
            protocol: device.protocol,
            command: 'LAUNCH_APP',
            detail: result.detail
          });
          return sendJson(res, 200, result);
        }

        if (req.method === 'POST' && action === 'wol') {
          const adapter = adapters.get(device.protocol);
          const wol = await adapter.wakeOnLan(device);
          broadcastEvent('telemetry', {
            level: 'ok',
            deviceId: device.id,
            deviceName: device.name,
            protocol: 'wol',
            command: 'WAKE_ON_LAN',
            detail: `Paquete mágico WoL enviado a ${device.mac}`
          });
          return sendJson(res, 200, { ok: true, wol });
        }
      }

      if (req.method === 'POST' && pathname === '/api/discover') {
        const body = await readJsonBody(req);
        const targetIp = typeof body.targetIp === 'string' ? body.targetIp.trim() : '';
        if (process.env.VERCEL) {
          const probeResults = targetIp ? await probeHostPorts(targetIp) : [];
          return sendJson(res, 200, {
            discovered: probeResults,
            irHubs: [],
            networkDevices: [],
            nearbyBluetooth: [],
            localInterfaces: [],
            serverlessNotice: probeResults.length
              ? null
              : 'La nube de Vercel no tiene acceso directo al Wi-Fi privado de tu casa. Inicia el puente local (npm start) en tu red o conecta un túnel HTTPS en Marcas y Puentes IR.'
          });
        }
        const result = await scanNetwork({
          targetIp,
          timeoutMs: Number(body.timeoutMs) || 2200
        });
        broadcastEvent('telemetry', {
          level: 'info',
          protocol: 'discovery',
          command: 'SCAN',
          detail: `Escaneo LAN completado: ${result.discovered.length} dispositivo(s) encontrado(s).`
        });
        return sendJson(res, 200, result);
      }

      if (req.method === 'GET' && pathname === '/api/ir/encode') {
        const profile = reqUrl.searchParams.get('profile') || 'nec_generic';
        const command = reqUrl.searchParams.get('command') || 'POWER';
        const encoded = encodeIrCommand(profile, command);
        if (!encoded) {
          return sendJson(res, 404, { error: `No existe código IR para ${command} en perfil ${profile}` });
        }
        return sendJson(res, 200, encoded);
      }

      if (req.method === 'POST' && pathname === '/api/ir-hubs') {
        const body = await readJsonBody(req);
        const hub = await store.upsertIrHub(body);
        return sendJson(res, 201, { hub, irHubs: store.listIrHubs() });
      }

      const hubDeleteMatch = pathname.match(/^\/api\/ir-hubs\/([^/]+)$/);
      if (req.method === 'DELETE' && hubDeleteMatch) {
        const hubId = decodeURIComponent(hubDeleteMatch[1]);
        await store.removeIrHub(hubId);
        return sendJson(res, 200, { deleted: true, irHubs: store.listIrHubs() });
      }

      if (req.method === 'POST' && pathname === '/api/macros') {
        const body = await readJsonBody(req);
        const macro = await store.upsertMacro(body);
        return sendJson(res, 201, { macro, macros: store.listMacros() });
      }

      const macroRunMatch = pathname.match(/^\/api\/macros\/([^/]+)\/run$/);
      if (req.method === 'POST' && macroRunMatch) {
        const macroId = decodeURIComponent(macroRunMatch[1]);
        const body = await readJsonBody(req);
        const macro = store.listMacros().find((m) => m.id === macroId);
        if (!macro) return sendJson(res, 404, { error: 'Macro no encontrada.' });

        const targetId = body.deviceId || store.getSettings().activeDeviceId;
        const device = store.getDevice(targetId);
        if (!device) return sendJson(res, 404, { error: 'No hay televisor activo para ejecutar la macro.' });

        const stepResults = [];
        for (const step of macro.steps) {
          if (!isValidCommand(step.command)) continue;
          const resStep = await executeDeviceCommand(device, step.command, { fallbackIr: true });
          stepResults.push({ command: step.command, ...resStep });
          if (step.delayMs > 0) {
            await new Promise((r) => setTimeout(r, Math.min(2000, Number(step.delayMs))));
          }
        }
        return sendJson(res, 200, { ok: true, macro: macro.name, results: stepResults });
      }

      // Static files from public/
      const cleanPath = pathname === '/' ? '/index.html' : pathname;
      const resolvedFile = path.resolve(PUBLIC_DIR, `.${cleanPath}`);
      if (!resolvedFile.startsWith(PUBLIC_DIR)) {
        return sendJson(res, 403, { error: 'Acceso denegado.' });
      }

      try {
        const stat = await fs.stat(resolvedFile);
        if (stat.isFile()) {
          const ext = path.extname(resolvedFile).toLowerCase();
          const data = await fs.readFile(resolvedFile);
          res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
          return res.end(data);
        }
      } catch {
        // Not found
      }

      return sendJson(res, 404, { error: 'Ruta no encontrada.' });
    } catch (err) {
      const code = err.statusCode || 500;
      return sendJson(res, code, { error: err.message || 'Error interno en Control Universal.' });
    }
  };

  const server = http.createServer(requestHandler);
  return { server, requestHandler, store, adapters };
}

let vercelAppPromise = null;

export default async function handler(req, res) {
  if (!vercelAppPromise) {
    vercelAppPromise = createAppServer().then(({ requestHandler }) => requestHandler);
  }
  const requestHandler = await vercelAppPromise;
  return requestHandler(req, res);
}

// Start server when run directly
const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const port = Number(process.env.PORT) || 3840;
  const host = process.env.HOST || '0.0.0.0';
  const { server } = await createAppServer();
  server.listen(port, host, () => {
    const lanIps = getLocalLanAddresses().map((a) => `http://${a.address}:${port}`);
    console.log(`\nControl Universal listo en:`);
    console.log(`  Local:   http://localhost:${port}`);
    for (const url of lanIps) {
      console.log(`  Red Wi-Fi (móvil/tablet): ${url}`);
    }
    console.log('');
  });
}
