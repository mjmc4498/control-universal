import dgram from 'node:dgram';
import net from 'node:net';
import os from 'node:os';
import { localRequest } from '../core/http-client.js';

const SSDP_ADDR = '239.255.255.250';
const SSDP_PORT = 1900;
const MDNS_ADDR = '224.0.0.251';
const MDNS_PORT = 5353;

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
  { port: 80, protocol: 'sony-bravia', brand: 'Sony', note: 'Posible Sony Bravia HTTP' }
];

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

async function fetchUpnpMetadata(location) {
  try {
    const res = await localRequest(location, { timeoutMs: 2000 });
    if (!res.ok || !res.text) return {};
    return {
      friendlyName: extractXmlTag(res.text, 'friendlyName'),
      manufacturer: extractXmlTag(res.text, 'manufacturer'),
      modelName: extractXmlTag(res.text, 'modelName'),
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
      open: await checkTcpPort(host, probe.port, 600)
    }))
  );

  const openMatches = checks.filter((c) => c.open);
  if (openMatches.length === 0) return [];

  // Prefer specific TV ports over generic port 80 unless Sony path responds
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
        if (!sonyCheck.ok && sonyCheck.status !== 401 && sonyCheck.status !== 403) {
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
 * Runs active SSDP M-SEARCH across the local LAN to discover Smart TVs.
 */
export async function discoverSsdp({ timeoutMs = 2200 } = {}) {
  const searchTargets = [
    'ssdp:all',
    'urn:dial-multiscreen-org:service:dial:1',
    'roku:ecp',
    'urn:schemas-upnp-org:device:MediaRenderer:1'
  ];

  const foundByKey = new Map();

  await new Promise((resolve) => {
    const socket = dgram.createSocket({ type: 'udp4', reuseAddr: true });
    const timer = setTimeout(() => {
      try {
        socket.close();
      } catch {
        // ignore
      }
      resolve();
    }, timeoutMs);

    socket.on('error', () => {
      clearTimeout(timer);
      try {
        socket.close();
      } catch {
        // ignore
      }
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
      try {
        socket.setMulticastTTL(2);
      } catch {
        // ignore
      }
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
    let port = 0;
    try {
      if (item.location) port = Number(new URL(item.location).port) || 80;
    } catch {
      port = 0;
    }
    const inferred = inferProtocolFromMetadata({
      manufacturer: meta.manufacturer,
      server: item.server,
      st: item.st,
      model: meta.modelName,
      port
    });
    enriched.push({
      host: item.host,
      port: port || (inferred.protocol === 'lg-webos' ? 3000 : inferred.protocol === 'samsung-tizen' ? 8002 : 0),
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
  parts.push(Buffer.from([0x00, 0x00, 0x0c, 0x00, 0x01])); // PTR IN
  return Buffer.concat(parts);
}

/**
 * Sends mDNS PTR queries for Android TV Remote, Google Cast, and AirPlay TVs.
 */
export async function discoverMdns({ timeoutMs = 1800 } = {}) {
  const services = [
    '_androidtvremote2._tcp.local',
    '_googlecast._tcp.local',
    '_airplay._tcp.local'
  ];
  const hosts = new Map();

  await new Promise((resolve) => {
    const socket = dgram.createSocket({ type: 'udp4', reuseAddr: true });
    const timer = setTimeout(() => {
      try {
        socket.close();
      } catch {
        // ignore
      }
      resolve();
    }, timeoutMs);

    socket.on('error', () => {
      clearTimeout(timer);
      try {
        socket.close();
      } catch {
        // ignore
      }
      resolve();
    });

    socket.on('message', (msg, rinfo) => {
      const ascii = msg.toString('latin1').replace(/[^\x20-\x7E]/g, ' ');
      if (ascii.includes('androidtvremote2') || ascii.includes('googlecast')) {
        hosts.set(rinfo.address, {
          host: rinfo.address,
          port: 6466,
          protocol: 'android-tv',
          brand: 'Android TV / Google TV',
          model: 'Google Cast / Android TV',
          name: `Android TV (${rinfo.address})`,
          source: 'mdns'
        });
      } else if (ascii.includes('airplay')) {
        if (!hosts.has(rinfo.address)) {
          hosts.set(rinfo.address, {
            host: rinfo.address,
            port: 7000,
            protocol: 'dlna-upnp',
            brand: 'AirPlay / Smart TV',
            model: 'AirPlay Compatible',
            name: `AirPlay TV (${rinfo.address})`,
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

  return [...hosts.values()];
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
 * Full LAN discovery combining SSDP, mDNS, and optional target IP probing.
 */
export async function scanNetwork({ targetIp = '', timeoutMs = 2200 } = {}) {
  const [ssdpResults, mdnsResults, probeResults] = await Promise.all([
    discoverSsdp({ timeoutMs }),
    discoverMdns({ timeoutMs: Math.min(1800, timeoutMs) }),
    targetIp ? probeHostPorts(targetIp) : Promise.resolve([])
  ]);

  const deduped = new Map();
  for (const item of [...probeResults, ...ssdpResults, ...mdnsResults]) {
    const key = `${item.host}|${item.protocol}`;
    if (!deduped.has(key)) {
      deduped.set(key, item);
    }
  }

  return {
    discovered: [...deduped.values()],
    localInterfaces: getLocalLanAddresses()
  };
}
