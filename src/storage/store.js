import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';

const DEFAULT_MACROS = [
  {
    id: 'macro-movie-night',
    name: 'Noche de Cine',
    icon: 'film',
    description: 'Enciende el televisor, abre Netflix y ajusta el volumen.',
    steps: [
      { command: 'POWER_ON', delayMs: 400 },
      { command: 'NETFLIX', delayMs: 600 },
      { command: 'VOL_UP', delayMs: 150 },
      { command: 'VOL_UP', delayMs: 150 }
    ]
  },
  {
    id: 'macro-mute-tv',
    name: 'Silencio Rápido',
    icon: 'volume-x',
    description: 'Silencia el televisor activo al instante.',
    steps: [{ command: 'MUTE', delayMs: 0 }]
  },
  {
    id: 'macro-youtube-start',
    name: 'Abrir YouTube',
    icon: 'play',
    description: 'Va al inicio y lanza YouTube.',
    steps: [
      { command: 'HOME', delayMs: 300 },
      { command: 'YOUTUBE', delayMs: 250 }
    ]
  }
];

function defaultStorePath() {
  if (process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME) {
    return '/tmp/control-universal-devices.json';
  }
  return path.resolve(process.cwd(), 'data', 'devices.json');
}

export class DeviceStore {
  constructor(filePath = defaultStorePath()) {
    this.filePath = filePath;
    this.state = {
      devices: [],
      macros: structuredClone(DEFAULT_MACROS),
      irHubs: [],
      settings: {
        activeDeviceId: null
      }
    };
    this.loaded = false;
  }

  async init() {
    if (this.loaded) return;
    try {
      await fs.mkdir(path.dirname(this.filePath), { recursive: true });
      const raw = await fs.readFile(this.filePath, 'utf8');
      const parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.devices)) {
        const realDevices = parsed.devices.filter((d) => d.id !== 'demo-living-room' && d.protocol !== 'virtual-demo');
        const activeId = realDevices.some((d) => d.id === parsed.settings?.activeDeviceId)
          ? parsed.settings.activeDeviceId
          : (realDevices[0]?.id || null);
        this.state = {
          devices: realDevices,
          macros: Array.isArray(parsed.macros) && parsed.macros.length > 0 ? parsed.macros : structuredClone(DEFAULT_MACROS),
          irHubs: Array.isArray(parsed.irHubs) ? parsed.irHubs : [],
          settings: { activeDeviceId: activeId }
        };
      }
    } catch (err) {
      if (err.code === 'EROFS' || err.code === 'EACCES') {
        this.filePath = '/tmp/control-universal-devices.json';
      } else if (err.code !== 'ENOENT') {
        throw err;
      }
      await this.save();
    }
    this.loaded = true;
  }

  async save() {
    try {
      await fs.mkdir(path.dirname(this.filePath), { recursive: true });
      await fs.writeFile(this.filePath, `${JSON.stringify(this.state, null, 2)}\n`, 'utf8');
    } catch (err) {
      if ((err.code === 'EROFS' || err.code === 'EACCES') && this.filePath !== '/tmp/control-universal-devices.json') {
        this.filePath = '/tmp/control-universal-devices.json';
        await fs.writeFile(this.filePath, `${JSON.stringify(this.state, null, 2)}\n`, 'utf8');
      } else {
        throw err;
      }
    }
  }

  listDevices() {
    return this.state.devices;
  }

  getDevice(id) {
    return this.state.devices.find((d) => d.id === id) || null;
  }

  async upsertDevice(input) {
    await this.init();
    const id = input.id || `tv-${crypto.randomUUID().slice(0, 8)}`;
    const existingIndex = this.state.devices.findIndex((d) => d.id === id);
    const normalized = {
      id,
      name: input.name?.trim() || `${input.brand || 'TV'} ${input.host || ''}`.trim(),
      brand: input.brand || 'Genérico',
      model: input.model || 'Universal',
      protocol: input.protocol || 'ir-bridge',
      host: input.host || '',
      port: input.port ? Number(input.port) : 0,
      mac: input.mac || '',
      room: input.room || 'General',
      paired: Boolean(input.paired),
      credentials: input.credentials || {},
      irProfile: input.irProfile || 'nec_generic',
      irHubId: input.irHubId || '',
      capabilities: Array.isArray(input.capabilities) ? input.capabilities : ['power', 'volume', 'channels', 'navigation'],
      updatedAt: new Date().toISOString()
    };

    if (existingIndex >= 0) {
      this.state.devices[existingIndex] = {
        ...this.state.devices[existingIndex],
        ...normalized,
        credentials: {
          ...(this.state.devices[existingIndex].credentials || {}),
          ...(input.credentials || {})
        }
      };
    } else {
      this.state.devices.push(normalized);
    }

    if (!this.state.settings.activeDeviceId) {
      this.state.settings.activeDeviceId = id;
    }

    await this.save();
    return this.getDevice(id);
  }

  async updateDeviceCredentials(id, credentials, paired = true) {
    await this.init();
    const device = this.getDevice(id);
    if (!device) return null;
    device.credentials = { ...(device.credentials || {}), ...credentials };
    device.paired = paired;
    device.updatedAt = new Date().toISOString();
    await this.save();
    return device;
  }

  async removeDevice(id) {
    await this.init();
    const before = this.state.devices.length;
    this.state.devices = this.state.devices.filter((d) => d.id !== id);
    if (this.state.settings.activeDeviceId === id) {
      this.state.settings.activeDeviceId = this.state.devices[0]?.id || null;
    }
    await this.save();
    return this.state.devices.length < before;
  }

  listIrHubs() {
    return this.state.irHubs;
  }

  async upsertIrHub(hub) {
    await this.init();
    const id = hub.id || `irhub-${crypto.randomUUID().slice(0, 8)}`;
    const idx = this.state.irHubs.findIndex((h) => h.id === id);
    const normalized = {
      id,
      name: hub.name || 'Puente IR Local',
      driver: hub.driver || 'esphome-http', // broadlink | esphome-http | tasmota-http | lirc-tcp | webhook
      host: hub.host || '',
      port: hub.port ? Number(hub.port) : 80,
      mac: hub.mac || '',
      endpoint: hub.endpoint || '',
      updatedAt: new Date().toISOString()
    };
    if (idx >= 0) {
      this.state.irHubs[idx] = { ...this.state.irHubs[idx], ...normalized };
    } else {
      this.state.irHubs.push(normalized);
    }
    await this.save();
    return normalized;
  }

  async removeIrHub(id) {
    await this.init();
    const before = this.state.irHubs.length;
    this.state.irHubs = this.state.irHubs.filter((h) => h.id !== id);
    await this.save();
    return this.state.irHubs.length < before;
  }

  listMacros() {
    return this.state.macros;
  }

  async upsertMacro(macro) {
    await this.init();
    const id = macro.id || `macro-${crypto.randomUUID().slice(0, 8)}`;
    const idx = this.state.macros.findIndex((m) => m.id === id);
    const normalized = {
      id,
      name: macro.name || 'Macro personalizada',
      icon: macro.icon || 'sparkles',
      description: macro.description || '',
      steps: Array.isArray(macro.steps) ? macro.steps : []
    };
    if (idx >= 0) {
      this.state.macros[idx] = normalized;
    } else {
      this.state.macros.push(normalized);
    }
    await this.save();
    return normalized;
  }

  async setActiveDevice(id) {
    await this.init();
    this.state.settings.activeDeviceId = id;
    await this.save();
    return this.state.settings;
  }

  getSettings() {
    return this.state.settings;
  }
}
