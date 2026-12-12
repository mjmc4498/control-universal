import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { buildMagicPacket } from '../src/core/wol.js';
import { encodeIrCommand, resolveIrProfile } from '../src/ir/encoder.js';
import { createAppServer } from '../src/server.js';
import { RokuEcpAdapter } from '../src/adapters/roku-ecp.js';
import { SonyBraviaAdapter } from '../src/adapters/sony-bravia.js';
import { PhilipsJointSpaceAdapter } from '../src/adapters/philips-jointspace.js';
import { PanasonicVieraAdapter } from '../src/adapters/panasonic-viera.js';
import vercelHandler from '../api/index.js';

async function withTempStore(fn) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'cu-test-'));
  const storePath = path.join(dir, 'devices.json');
  try {
    return await fn(storePath);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}

async function startMockHttpServer(handler) {
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = Buffer.concat(chunks).toString('utf8');
    await handler(req, res, body);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  return {
    port: addr.port,
    close: () => new Promise((resolve) => server.close(resolve))
  };
}

test('Wake-on-LAN builds valid 102-byte magic packet and rejects invalid MAC', () => {
  const packet = buildMagicPacket('AA:BB:CC:DD:EE:FF');
  assert.equal(packet.length, 102);
  assert.deepEqual(packet.subarray(0, 6), Buffer.from([0xff, 0xff, 0xff, 0xff, 0xff, 0xff]));
  assert.deepEqual(packet.subarray(6, 12), Buffer.from([0xaa, 0xbb, 0xcc, 0xdd, 0xee, 0xff]));
  assert.deepEqual(packet.subarray(96, 102), Buffer.from([0xaa, 0xbb, 0xcc, 0xdd, 0xee, 0xff]));

  assert.throws(() => buildMagicPacket('invalid-mac'), /inválida/i);
});

test('IR encoder generates NEC, SAMSUNG32, SONY_SIRC12, RC5, Pronto Hex, and Broadlink packets', () => {
  const lg = encodeIrCommand('lg', 'POWER');
  assert.equal(lg.protocol, 'NEC');
  assert.equal(lg.codeHex, '0x20DF10EF');
  assert.ok(lg.prontoHex.startsWith('0000 '));
  assert.ok(lg.broadlinkHex.startsWith('2600'));

  const samsung = encodeIrCommand('samsung', 'VOL_UP');
  assert.equal(samsung.protocol, 'SAMSUNG32');
  assert.equal(samsung.rawTimings[0], 4500);

  const sony = encodeIrCommand('sony', 'MUTE');
  assert.equal(sony.protocol, 'SONY_SIRC12');
  assert.equal(sony.carrierHz, 40000);

  const philips = encodeIrCommand('philips_rc5', 'POWER');
  assert.equal(philips.protocol, 'RC5');

  const kalley = resolveIrProfile('kalley');
  assert.equal(kalley.name, 'nec_generic');
});

test('Roku ECP, Sony Bravia, Philips JointSpace, and Panasonic Viera adapters send valid protocol payloads', async () => {
  const recorded = [];
  const mock = await startMockHttpServer((req, res, body) => {
    recorded.push({ method: req.method, url: req.url, headers: req.headers, body });
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.end('OK');
  });

  try {
    const roku = new RokuEcpAdapter();
    await roku.sendCommand({ host: '127.0.0.1', port: mock.port }, 'VOL_UP');
    await roku.sendText({ host: '127.0.0.1', port: mock.port }, 'TV');

    const sony = new SonyBraviaAdapter();
    await sony.sendCommand({ host: '127.0.0.1', port: mock.port, credentials: { psk: '9999' } }, 'OK');

    const philips = new PhilipsJointSpaceAdapter();
    await philips.sendCommand({ host: '127.0.0.1', port: mock.port }, 'HOME');

    const panasonic = new PanasonicVieraAdapter();
    await panasonic.sendCommand({ host: '127.0.0.1', port: mock.port }, 'MUTE');

    assert.equal(recorded[0].url, '/keypress/VolumeUp');
    assert.equal(recorded[1].url, '/keypress/Lit_T');
    assert.equal(recorded[2].url, '/keypress/Lit_V');
    assert.equal(recorded[3].url, '/sony/ircc');
    assert.equal(recorded[3].headers['x-auth-psk'], '9999');
    assert.match(recorded[3].body, /<IRCCCode>/);
    assert.equal(recorded[4].url, '/1/input/key');
    assert.match(recorded[4].body, /"Home"/);
    assert.equal(recorded[5].url, '/nrc/control_0');
    assert.match(recorded[5].body, /NRC_MUTE-ONOFF/);
  } finally {
    await mock.close();
  }
});

test('Control Universal API server manages real TVs, macros, IR hubs, and fallback IR', async () => {
  const irTransmissions = [];
  const irMock = await startMockHttpServer((req, res, body) => {
    irTransmissions.push({ url: req.url, body: JSON.parse(body) });
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true }));
  });

  const rokuMock = await startMockHttpServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.end('OK');
  });

  await withTempStore(async (storePath) => {
    const { server } = await createAppServer({ storePath });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address();
    const base = `http://127.0.0.1:${port}`;

    try {
      const health = await fetch(`${base}/api/health`).then((r) => r.json());
      assert.equal(health.ok, true);
      assert.equal(health.app, 'Control Universal');
      assert.ok(health.protocols.length >= 10);

      const brands = await fetch(`${base}/api/brands`).then((r) => r.json());
      assert.ok(brands.brands.length >= 30);

      // Register a real Roku/TCL TV and test commands + macro
      const rokuTv = await fetch(`${base}/api/devices`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'TCL Sala',
          brand: 'TCL',
          protocol: 'roku-ecp',
          host: '127.0.0.1',
          port: rokuMock.port,
          paired: true
        })
      }).then((r) => r.json());

      const volRes = await fetch(`${base}/api/devices/${rokuTv.device.id}/command`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ command: 'VOL_UP' })
      }).then((r) => r.json());
      assert.equal(volRes.ok, true);
      assert.match(volRes.detail, /VolumeUp/);

      // Run Night Movie macro on real device
      const macroRes = await fetch(`${base}/api/macros/macro-movie-night/run`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ deviceId: rokuTv.device.id })
      }).then((r) => r.json());
      assert.equal(macroRes.ok, true);
      assert.equal(macroRes.results.length, 4);

      // Add ESPHome IR Hub and an IR-only vintage TV
      const hubRes = await fetch(`${base}/api/ir-hubs`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'ESP32 Sala',
          driver: 'esphome-http',
          host: '127.0.0.1',
          port: irMock.port
        })
      }).then((r) => r.json());
      assert.equal(hubRes.irHubs.length, 1);

      const tvRes = await fetch(`${base}/api/devices`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'Sony Trinitron CRT',
          brand: 'Sony',
          protocol: 'ir-bridge',
          irProfile: 'sony',
          irHubId: hubRes.hub.id
        })
      }).then((r) => r.json());

      const irCmdRes = await fetch(`${base}/api/devices/${tvRes.device.id}/command`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ command: 'POWER' })
      }).then((r) => r.json());
      assert.equal(irCmdRes.ok, true);
      assert.equal(irTransmissions.length, 1);
      assert.equal(irTransmissions[0].body.carrier_frequency, 40000);

      // Static UI served cleanly
      const htmlRes = await fetch(`${base}/`);
      assert.equal(htmlRes.status, 200);
      const html = await htmlRes.text();
      assert.match(html, /Control Universal/);
    } finally {
      await new Promise((resolve) => server.close(resolve));
      await irMock.close();
      await rokuMock.close();
    }
  });
});

test('Vercel serverless entrypoint handles /api/health, /api/discover, and real IR encode cleanly', async () => {
  const prevVercel = process.env.VERCEL;
  process.env.VERCEL = '1';
  const server = http.createServer((req, res) => vercelHandler(req, res));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;

  try {
    const health = await fetch(`${base}/api/health`).then((r) => r.json());
    assert.equal(health.ok, true);
    assert.equal(health.runtime, 'vercel-serverless');

    const discover = await fetch(`${base}/api/discover`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}'
    }).then((r) => r.json());
    assert.ok(discover.serverlessNotice);

    const irRes = await fetch(`${base}/api/ir/encode?profile=lg&command=POWER`).then((r) => r.json());
    assert.equal(irRes.protocol, 'NEC');
    assert.equal(irRes.codeHex, '0x20DF10EF');
  } finally {
    if (prevVercel === undefined) delete process.env.VERCEL;
    else process.env.VERCEL = prevVercel;
    await new Promise((resolve) => server.close(resolve));
  }
});
