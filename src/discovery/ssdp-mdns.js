import dgram from 'node:dgram';
import net from 'node:net';
import os from 'node:os';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { localRequest } from '../core/http-client.js';

const execFileAsync = promisify(execFile);

const SSDP_ADDR = '239.255.255.250';
const SSDP_PORT = 1900;
const MDNS_ADDR = '224.0.0.251';
const MDNS_PORT = 5353;

const CONTROL_PORT_BY_PROTOCOL = {
  'samsung-tizen': 8002,
  'lg-webos': 3000,
  'roku-ecp': 8060,
  'sony-bravia': 80,
  'android-tv': 6466,
  'vizio-smartcast': 7345,
  'philips-jointspace': 1925,
  'panasonic-viera': 55000
};

const BRAND_PORT_PROBES = [
  { port: 8002, protocol: 'samsung-tizen', brand: 'Samsung', note: 'Samsung Tizen WSS' },
  { port: 8001, protocol: 'samsung-tizen', brand: 'Samsung', note: 'Samsung Tizen WS' },
  { port: 3000, protocol: 'lg-webos', brand: 'LG', note: 'LG webOS SSAP' },
  { port: 3001, protocol: 'lg-webos', brand: 'LG', note: 'LG webOS SSAP TLS' },
  { port: 8060, protocol: 'roku-ecp', brand: 'Roku / TCL / Hisense', note: 'Roku ECP' },
  { port: 6466, protocol: 'android-tv', brand: 'Android TV / Google TV', note: 'Android TV Remote v2' },
  { port: 7345, protocol: 'vizio-smartcast', brand: 'Vizio', note: 'Vizio SmartCast' },
  { port: 1925, protocol: 'philips-jointspace', brand: 'Philips', note: 'Philips JointSpace' },
  { port: 55000, protocol: 'panasonic-viera', brand: 'Panasonic', note: 'Panasonic Viera' },
  { port: 80, protocol: 'sony-bravia', brand: 'Sony', note: 'Sony Bravia HTTP' }
];

const SUBNET_SWEEP_PORTS = [
  { port: 3000, protocol: 'lg-webos', brand: 'LG' },
  { port: 8002, protocol: 'samsung-tizen', brand: 'Samsung' },
  { port: 8001, protocol: 'samsung-tizen', brand: 'Samsung' },
  { port: 8060, protocol: 'roku-ecp', brand: 'Roku TV' },
  { port: 6466, protocol: 'android-tv', brand: 'Android TV / Google TV' },
  { port: 7345, protocol: 'vizio-smartcast', brand: 'Vizio' },
  { port: 1925, protocol: 'philips-jointspace', brand: 'Philips' },
  { port: 55000, protocol: 'panasonic-viera', brand: 'Panasonic' }
];

function normalizeMac(mac) {
  if (!mac) return '';
  const parts = mac.trim().split(':').map((p) => p.padStart(2, '0').toUpperCase());
  return parts.length === 6 ? parts.join(':') : mac.toUpperCase();
}

function parseSsdpHeaders(raw) {
  const lines = raw.split(/\r?\n/);
  const headers = {};
  for (const line of lines.slice(1)) {
    const idx = line.indexOf(':');
    if (idx > 0) {
      headers[line.slice(0, idx).trim().toLowerCase()] = line.slice(idx + 1).trim();
    }
  }
  return headers;
}

function inferProtocolFromMetadata({ manufacturer = '', server = '', st = '', model = '', port = 0 }) {
  const hay = `${manufacturer} ${server} ${st} ${model}`.toLowerCase();
  if (hay.includes('samsung') || port === 8001 || port === 8002) return { protocol: 'samsung-tizen', brand: 'Samsung' };
  if (hay.includes('lg') || hay.includes('webos') || port === 3000 || port === 3001) return { protocol: 'lg-webos', brand: 'LG' };
  if (hay.includes('roku') || port === 8060) return { protocol: 'roku-ecp', brand: 'Roku TV' };
  if (hay.includes('sony') || hay.includes('bravia')) return { protocol: 'sony-bravia', brand: 'Sony' };
  if (hay.includes('vizio') || port === 7345 || port === 9000) return { protocol: 'vizio-smartcast', brand: 'Vizio' };
  if (hay.includes('philips') || port === 1925 || port === 1926) return { protocol: 'philips-jointspace', brand: 'Philips' };
  if (hay.includes('panasonic') || hay.includes('viera') || port === 55000) return { protocol: 'panasonic-viera', brand: 'Panasonic' };
  if (hay.includes('android') || hay.includes('google') || port === 6466) return { protocol: 'android-tv', brand: 'Android TV / Google TV' };
  return { protocol: 'dlna-upnp', brand: manufacturer || 'Smart TV DLNA' };
}

function extractXmlTag(xml, tag) {
  const m = xml.match(new RegExp(`<${tag}[^>]*>([^<]+)</${tag}>`, 'i'));
  return m ? m[1].trim() : '';
}

function isRouterOrNonTvDevice({ location = '', st = '', deviceType = '', friendlyName = '' }) {
  const hay = `${location} ${st} ${deviceType} ${friendlyName}`.toLowerCase();
  return (
    hay.includes('upnpap.xml') ||
    hay.includes('internetgatewaydevice') ||
    hay.includes('wandevice') ||
    hay.includes('wanconnectiondevice') ||
    hay.includes('wfadevice') ||
    hay.includes('router') ||
    hay.includes('printer')
  );
}

async function fetchUpnpMetadata(location) {
  try {
    const res = await localRequest(location, { timeoutMs: 2000 });
    if (!res.ok || !res.text || /<html/i.test(res.text)) return {};
    return {
      friendlyName: extractXmlTag(res.text, 'friendlyName'),
      manufacturer: extractXmlTag(res.text, 'manufacturer'),
      modelName: extractXmlTag(res.text, 'modelName'),
      deviceType: extractXmlTag(res.text, 'deviceType'),
      udn: extractXmlTag(res.text, 'UDN')
    };
  } catch {
    return {};
  }
}

export function checkTcpPort(host, port, timeoutMs = 450) {
  return new Promise((resolve) => {
    const socket = new net.Socket();
    let open = false;
    socket.setTimeout(timeoutMs);
    socket.on('connect', () => {
      open = true;
      socket.destroy();
    });
    socket.on('timeout', () => socket.destroy());
    socket.on('error', () => socket.destroy());
    socket.on('close', () => resolve(open));
    socket.connect(port, host);
  });
}

/**
 * Probes a single IP address across all known Smart TV ports to identify the brand/protocol.
 */
export async function probeHostPorts(host) {
  const checks = await Promise.all(
    BRAND_PORT_PROBES.map(async (probe) => ({
      ...probe,
      open: await checkTcpPort(host, probe.port, 550)
    }))
  );

  const openMatches = checks.filter((c) => c.open);
  if (openMatches.length === 0) return [];

  const results = [];
  for (const match of openMatches) {
    if (match.port === 80) {
      try {
        const sonyCheck = await localRequest(`http://${host}/sony/system`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: { id: 1, method: 'getInterfaceInformation', version: '1.0', params: [] },
          timeoutMs: 900
        });
        const isValidSonyJson = sonyCheck.json && (Array.isArray(sonyCheck.json.result) || Array.isArray(sonyCheck.json.error));
        if (!isValidSonyJson) {
          continue;
        }
      } catch {
        continue;
      }
    }
    results.push({
      host,
      port: match.port,
      protocol: match.protocol,
      brand: match.brand,
      name: `${match.brand} (${host})`,
      source: 'port-probe',
      note: match.note
    });
  }
  return results;
}

/**
 * Reads active IPv4 neighbors from the local ARP cache (IP + MAC + hostname).
 */
export async function discoverArpNeighbors(selfIps = new Set()) {
  try {
    let stdout = '';
    try {
      ({ stdout } = await execFileAsync('arp', ['-an'], { timeout: 2500 }));
    } catch {
      ({ stdout } = await execFileAsync('/usr/sbin/arp', ['-an'], { timeout: 2500 }));
    }
    const neighbors = [];
    for (const line of stdout.split(/\r?\n/)) {
      const m = line.match(/^([^\s]+)\s+\((\d+\.\d+\.\d+\.\d+)\)\s+at\s+([0-9a-fA-F:]+)\s+/);
      if (!m) continue;
      const hostname = m[1] === '?' ? '' : m[1];
      const host = m[2];
      const mac = normalizeMac(m[3]);
      if (selfIps.has(host)) continue;
      if (host.startsWith('224.') || host.startsWith('239.') || host.endsWith('.255') || mac === 'FF:FF:FF:FF:FF:FF') {
        continue;
      }
      neighbors.push({
        host,
        mac,
        hostname,
        name: hostname || `Dispositivo (${host})`,
        source: 'arp-lan'
      });
    }
    return neighbors;
  } catch {
    return [];
  }
}

/**
 * Discovers Broadlink RM IR hubs on the local network via UDP broadcast (port 80).
 */
export async function discoverBroadlinkIrHubs({ timeoutMs = 1100 } = {}) {
  const packet = Buffer.alloc(0x30, 0);
  const now = new Date();
  const tzOffset = Math.trunc(-now.getTimezoneOffset() / 60);
  packet.writeInt32LE(tzOffset, 0x08);
  packet.writeUInt16LE(now.getFullYear(), 0x0c);
  packet[0x0e] = now.getMinutes();
  packet[0x0f] = now.getHours();
  packet[0x10] = now.getFullYear() % 100;
  packet[0x11] = now.getDay() || 7;
  packet[0x12] = now.getDate();
  packet[0x13] = now.getMonth() + 1;
  packet[0x26] = 6; // discovery command

  let checksum = 0xbeaf;
  for (let i = 0; i < packet.length; i += 1) {
    checksum = (checksum + packet[i]) & 0xffff;
  }
  packet.writeUInt16LE(checksum, 0x20);

  const hubs = [];
  await new Promise((resolve) => {
    const socket = dgram.createSocket({ type: 'udp4', reuseAddr: true });
    const timer = setTimeout(() => {
      try { socket.close(); } catch { /* ignore */ }
      resolve();
    }, timeoutMs);

    socket.on('error', () => {
      clearTimeout(timer);
      try { socket.close(); } catch { /* ignore */ }
      resolve();
    });

    socket.on('message', (_msg, rinfo) => {
      if (!hubs.some((h) => h.host === rinfo.address)) {
        hubs.push({
          host: rinfo.address,
          port: 80,
          driver: 'broadlink',
          name: `Broadlink IR Hub (${rinfo.address})`,
          source: 'broadlink-udp'
        });
      }
    });

    socket.bind(0, () => {
      try {
        socket.setBroadcast(true);
        socket.send(packet, 0, packet.length, 80, '255.255.255.255');
      } catch {
        // ignore
      }
    });
  });

  return hubs;
}

/**
 * Lists nearby / known Bluetooth devices on macOS without blocking.
 */
export async function discoverBluetoothNearby() {
  if (process.platform !== 'darwin') return [];
  try {
    const { stdout } = await execFileAsync('system_profiler', ['SPBluetoothDataType', '-json'], { timeout: 3500 });
    const parsed = JSON.parse(stdout);
    const root = parsed?.SPBluetoothDataType?.[0];
    if (!root) return [];

    const items = [];
    const collect = (arr, connected) => {
      if (!Array.isArray(arr)) return;
      for (const entry of arr) {
        for (const [name, info] of Object.entries(entry || {})) {
          items.push({
            name,
            address: info?.device_address || '',
            type: info?.device_minorType || 'Bluetooth',
            connected
          });
        }
      }
    };

    collect(root.device_connected, true);
    collect(root.device_not_connected, false);
    return items;
  } catch {
    return [];
  }
}

/**
 * Runs active SSDP M-SEARCH across the local LAN to discover Smart TVs.
 */
export async function discoverSsdp({ timeoutMs = 2200 } = {}) {
  const searchTargets = [
    'urn:dial-multiscreen-org:service:dial:1',
    'roku:ecp',
    'urn:schemas-upnp-org:device:MediaRenderer:1',
    'urn:lge-com:service:webos-second-screen:1',
    'urn:samsung.com:device:RemoteControlReceiver:1',
    'ssdp:all'
  ];

  const foundByKey = new Map();

  await new Promise((resolve) => {
    const socket = dgram.createSocket({ type: 'udp4', reuseAddr: true });
    const timer = setTimeout(() => {
      try { socket.close(); } catch { /* ignore */ }
      resolve();
    }, timeoutMs);

    socket.on('error', () => {
      clearTimeout(timer);
      try { socket.close(); } catch { /* ignore */ }
      resolve();
    });

    socket.on('message', (msg, rinfo) => {
      const headers = parseSsdpHeaders(msg.toString('utf8'));
      const location = headers.location || '';
      const key = `${rinfo.address}|${location || headers.usn || headers.st || ''}`;
      if (!foundByKey.has(key)) {
        foundByKey.set(key, {
          host: rinfo.address,
          location,
          server: headers.server || '',
          st: headers.st || '',
          usn: headers.usn || ''
        });
      }
    });

    socket.bind(0, () => {
      try { socket.setMulticastTTL(2); } catch { /* ignore */ }
      for (const st of searchTargets) {
        const packet = Buffer.from([
          'M-SEARCH * HTTP/1.1',
          `HOST: ${SSDP_ADDR}:${SSDP_PORT}`,
          'MAN: "ssdp:discover"',
          'MX: 2',
          `ST: ${st}`,
          '',
          ''
        ].join('\r\n'));
        socket.send(packet, 0, packet.length, SSDP_PORT, SSDP_ADDR);
      }
    });
  });

  const enriched = [];
  for (const item of foundByKey.values()) {
    const meta = item.location ? await fetchUpnpMetadata(item.location) : {};
    if (isRouterOrNonTvDevice({ location: item.location, st: item.st, deviceType: meta.deviceType, friendlyName: meta.friendlyName })) {
      continue;
    }

    let xmlPort = 0;
    try {
      if (item.location) xmlPort = Number(new URL(item.location).port) || 80;
    } catch {
      xmlPort = 0;
    }

    const inferred = inferProtocolFromMetadata({
      manufacturer: meta.manufacturer,
      server: item.server,
      st: item.st,
      model: meta.modelName,
      port: xmlPort
    });

    const isTvService = inferred.protocol !== 'dlna-upnp' || Boolean(meta.friendlyName) || /mediarenderer|dial/i.test(`${item.st} ${meta.deviceType || ''}`);
    if (!isTvService) continue;

    const controlPort = CONTROL_PORT_BY_PROTOCOL[inferred.protocol] || xmlPort;

    enriched.push({
      host: item.host,
      port: controlPort,
      name: meta.friendlyName || `${inferred.brand} (${item.host})`,
      brand: meta.manufacturer || inferred.brand,
      model: meta.modelName || 'Smart TV',
      protocol: inferred.protocol,
      source: 'ssdp',
      location: item.location
    });
  }

  return enriched;
}

function buildMdnsPtrQuery(serviceName) {
  const labels = serviceName.split('.').filter(Boolean);
  const parts = [Buffer.from([0x00, 0x00, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00])];
  for (const label of labels) {
    const buf = Buffer.from(label, 'utf8');
    parts.push(Buffer.from([buf.length]), buf);
  }
  parts.push(Buffer.from([0x00, 0x00, 0x0c, 0x00, 0x01]));
  return Buffer.concat(parts);
}

/**
 * Sends mDNS PTR queries for Android TV, Google Cast, AirPlay, Fire TV, and ESPHome IR hubs.
 */
export async function discoverMdns({ timeoutMs = 1600 } = {}) {
  const services = [
    '_androidtvremote2._tcp.local',
    '_googlecast._tcp.local',
    '_airplay._tcp.local',
    '_amzn-wplay._tcp.local',
    '_esphomelib._tcp.local'
  ];
  const tvHosts = new Map();
  const irHubs = [];

  await new Promise((resolve) => {
    const socket = dgram.createSocket({ type: 'udp4', reuseAddr: true });
    const timer = setTimeout(() => {
      try { socket.close(); } catch { /* ignore */ }
      resolve();
    }, timeoutMs);

    socket.on('error', () => {
      clearTimeout(timer);
      try { socket.close(); } catch { /* ignore */ }
      resolve();
    });

    socket.on('message', (msg, rinfo) => {
      const ascii = msg.toString('latin1').replace(/[^\x20-\x7E]/g, ' ');
      if (ascii.includes('esphomelib')) {
        if (!irHubs.some((h) => h.host === rinfo.address)) {
          irHubs.push({
            host: rinfo.address,
            port: 80,
            driver: 'esphome-http',
            name: `ESPHome Hub (${rinfo.address})`,
            source: 'mdns'
          });
        }
      } else if (ascii.includes('androidtvremote2') || ascii.includes('googlecast') || ascii.includes('amzn-wplay')) {
        tvHosts.set(rinfo.address, {
          host: rinfo.address,
          port: 6466,
          protocol: 'android-tv',
          brand: ascii.includes('amzn-wplay') ? 'Amazon Fire TV' : 'Android TV / Google TV',
          model: 'Smart TV / Streaming',
          name: `${ascii.includes('amzn-wplay') ? 'Fire TV' : 'Android TV'} (${rinfo.address})`,
          source: 'mdns'
        });
      } else if (ascii.includes('airplay')) {
        if (!tvHosts.has(rinfo.address)) {
          tvHosts.set(rinfo.address, {
            host: rinfo.address,
            port: 7000,
            protocol: 'dlna-upnp',
            brand: 'AirPlay / Apple TV',
            model: 'AirPlay Compatible',
            name: `AirPlay (${rinfo.address})`,
            source: 'mdns'
          });
        }
      }
    });

    socket.bind(0, () => {
      for (const svc of services) {
        const packet = buildMdnsPtrQuery(svc);
        socket.send(packet, 0, packet.length, MDNS_PORT, MDNS_ADDR);
      }
    });
  });

  return { tvHosts: [...tvHosts.values()], irHubs };
}

/**
 * Fast concurrent TCP port sweep across the primary /24 subnet to catch TVs when multicast is blocked.
 */
export async function scanLocalSubnet(localInterfaces) {
  const primary = localInterfaces[0];
  if (!primary) return [];
  const octets = primary.address.split('.');
  if (octets.length !== 4) return [];
  const prefix = octets.slice(0, 3).join('.');
  const selfHost = Number(octets[3]);

  const found = [];
  const batchSize = 32;
  const targets = [];
  for (let i = 1; i <= 254; i += 1) {
    if (i === selfHost) continue;
    targets.push(`${prefix}.${i}`);
  }

  for (let idx = 0; idx < targets.length; idx += batchSize) {
    const batch = targets.slice(idx, idx + batchSize);
    await Promise.all(
      batch.map(async (ip) => {
        for (const probe of SUBNET_SWEEP_PORTS) {
          const open = await checkTcpPort(ip, probe.port, 280);
          if (open) {
            found.push({
              host: ip,
              port: probe.port,
              protocol: probe.protocol,
              brand: probe.brand,
              name: `${probe.brand} (${ip})`,
              source: 'subnet-scan'
            });
            break;
          }
        }
      })
    );
  }

  return found;
}

export function getLocalLanAddresses() {
  const interfaces = os.networkInterfaces();
  const addresses = [];
  for (const [iface, list] of Object.entries(interfaces)) {
    for (const entry of list || []) {
      if (entry.family === 'IPv4' && !entry.internal) {
        addresses.push({ iface, address: entry.address, netmask: entry.netmask });
      }
    }
  }
  return addresses;
}

/**
 * Full discovery across the local Wi-Fi network and nearby devices:
 * SSDP + mDNS + Target IP probe + Subnet sweep + ARP LAN neighbors + Broadlink/ESPHome IR hubs + Nearby Bluetooth.
 */
export async function scanNetwork({ targetIp = '', timeoutMs = 2200, includeSubnetSweep = true } = {}) {
  const localInterfaces = getLocalLanAddresses();
  const selfIps = new Set(localInterfaces.map((i) => i.address));

  const [ssdpResults, mdnsRes, probeResults, subnetResults, arpNeighbors, broadlinkHubs, nearbyBluetooth] = await Promise.all([
    discoverSsdp({ timeoutMs }),
    discoverMdns({ timeoutMs: Math.min(1600, timeoutMs) }),
    targetIp ? probeHostPorts(targetIp) : Promise.resolve([]),
    includeSubnetSweep ? scanLocalSubnet(localInterfaces) : Promise.resolve([]),
    discoverArpNeighbors(selfIps),
    discoverBroadlinkIrHubs({ timeoutMs: 1000 }),
    discoverBluetoothNearby()
  ]);

  const macByHost = new Map(arpNeighbors.map((n) => [n.host, n.mac]));

  const deduped = new Map();
  for (const item of [...probeResults, ...ssdpResults, ...mdnsRes.tvHosts, ...subnetResults]) {
    if (!item.host || selfIps.has(item.host)) continue;
    const key = `${item.host}|${item.protocol}`;
    if (!deduped.has(key)) {
      deduped.set(key, {
        ...item,
        mac: item.mac || macByHost.get(item.host) || ''
      });
    }
  }

  const discovered = [...deduped.values()];
  const tvHostsSet = new Set(discovered.map((d) => d.host));

  const networkDevices = arpNeighbors.map((n) => ({
    ...n,
    isTv: tvHostsSet.has(n.host)
  }));

  const irHubs = [...broadlinkHubs, ...mdnsRes.irHubs].filter(
    (hub, idx, arr) => arr.findIndex((x) => x.host === hub.host && x.driver === hub.driver) === idx
  );

  return {
    discovered,
    irHubs,
    networkDevices,
    nearbyBluetooth,
    localInterfaces
  };
}
