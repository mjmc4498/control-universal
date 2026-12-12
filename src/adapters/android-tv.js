import tls from 'node:tls';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { BaseAdapter } from './base.js';

const execFileAsync = promisify(execFile);

const ANDROID_KEYCODES = {
  POWER: 26,
  POWER_ON: 224,
  POWER_OFF: 223,
  VOL_UP: 24,
  VOL_DOWN: 25,
  MUTE: 164,
  CH_UP: 166,
  CH_DOWN: 167,
  UP: 19,
  DOWN: 20,
  LEFT: 21,
  RIGHT: 22,
  OK: 23,
  BACK: 4,
  HOME: 3,
  MENU: 82,
  SOURCE: 178,
  INFO: 165,
  SETTINGS: 176,
  PLAY: 126,
  PAUSE: 127,
  STOP: 86,
  REWIND: 89,
  FAST_FORWARD: 90,
  NUM_0: 7,
  NUM_1: 8,
  NUM_2: 9,
  NUM_3: 10,
  NUM_4: 11,
  NUM_5: 12,
  NUM_6: 13,
  NUM_7: 14,
  NUM_8: 15,
  NUM_9: 16,
  COLOR_RED: 183,
  COLOR_GREEN: 184,
  COLOR_YELLOW: 185,
  COLOR_BLUE: 186
};

const PACKAGE_IDS = {
  NETFLIX: 'com.netflix.ninja',
  YOUTUBE: 'com.google.android.youtube.tv',
  PRIME: 'com.amazon.amazonvideo.livingroom',
  DISNEY: 'com.disney.disneyplus'
};

/**
 * Encodes a varint-prefixed protobuf message for Android TV Remote v2 (port 6466/6467).
 */
function encodeVarint(value) {
  const bytes = [];
  let v = value >>> 0;
  while (v >= 0x80) {
    bytes.push((v & 0x7f) | 0x80);
    v >>>= 7;
  }
  bytes.push(v);
  return Buffer.from(bytes);
}

function buildRemoteKeyInjectPacket(keyCode, direction = 3) {
  // RemoteMessage.remote_key_inject (field 10, wire type 2 = 0x52)
  // -> RemoteKeyInject { key_code (field 1 varint), direction (field 2 varint: 3=SHORT) }
  const inner = Buffer.concat([
    Buffer.from([0x08]),
    encodeVarint(keyCode),
    Buffer.from([0x10]),
    encodeVarint(direction)
  ]);
  const msg = Buffer.concat([
    Buffer.from([0x52]),
    encodeVarint(inner.length),
    inner
  ]);
  return Buffer.concat([encodeVarint(msg.length), msg]);
}

/**
 * Android TV / Google TV adapter.
 * Supports Remote Protocol v2 (TLS port 6466/6467) and optional ADB TCP fallback (port 5555).
 */
export class AndroidTvAdapter extends BaseAdapter {
  constructor({ store } = {}) {
    super('android-tv', 'Android TV / Google TV');
    this.store = store;
  }

  async pair(device, { mode } = {}) {
    if (!device.host) throw new Error('Falta la IP del televisor Android TV / Google TV.');

    if (mode === 'adb' || device.credentials?.transport === 'adb') {
      await execFileAsync('adb', ['connect', `${device.host}:${Number(device.port) || 5555}`]);
      if (this.store) {
        await this.store.updateDeviceCredentials(device.id, { transport: 'adb' }, true);
      }
      return { paired: true, message: 'Conectado vía ADB TCP. Acepta la depuración en tu TV si aparece.' };
    }

    // Verify TLS port 6466 or 6467 reachability
    const port = Number(device.port) || 6466;
    await new Promise((resolve, reject) => {
      const sock = tls.connect({ host: device.host, port, rejectUnauthorized: false, timeout: 4000 }, () => {
        sock.end();
        resolve();
      });
      sock.on('timeout', () => {
        sock.destroy();
        reject(new Error(`Timeout conectando al puerto Android TV ${port}`));
      });
      sock.on('error', reject);
    });

    if (this.store) {
      await this.store.updateDeviceCredentials(device.id, { transport: 'remote-v2' }, true);
    }
    return {
      paired: true,
      message: `Puerto Android TV Remote (${port}) accesible. Si la TV requiere depuración ADB sin certificado, configura el modo ADB en ajustes del dispositivo.`
    };
  }

  async sendCommand(device, command) {
    if (!device.host) throw new Error('Falta la IP del televisor Android TV.');

    if (command === 'POWER_ON' && device.mac) {
      const wol = await this.wakeOnLan(device);
      return { ok: true, protocol: this.id, detail: `Wake-on-LAN enviado a Android TV (${device.mac})`, wol };
    }

    if (PACKAGE_IDS[command] && device.credentials?.transport === 'adb') {
      return this.launchApp(device, PACKAGE_IDS[command]);
    }

    const keyCode = ANDROID_KEYCODES[command];
    if (!keyCode) {
      if (PACKAGE_IDS[command]) {
        return this.launchApp(device, PACKAGE_IDS[command]);
      }
      throw new Error(`Comando ${command} no mapeado en Android TV.`);
    }

    if (device.credentials?.transport === 'adb') {
      const target = `${device.host}:${Number(device.port) || 5555}`;
      await execFileAsync('adb', ['-s', target, 'shell', 'input', 'keyevent', String(keyCode)]);
      return { ok: true, protocol: this.id, detail: `ADB keyevent ${keyCode} (${command})` };
    }

    const port = Number(device.port) || 6466;
    const packet = buildRemoteKeyInjectPacket(keyCode, 3);
    await new Promise((resolve, reject) => {
      const sock = tls.connect({ host: device.host, port, rejectUnauthorized: false, timeout: 4000 }, () => {
        sock.write(packet, () => {
          setTimeout(() => {
            sock.end();
            resolve();
          }, 80);
        });
      });
      sock.on('timeout', () => {
        sock.destroy();
        reject(new Error(`Timeout enviando tecla a Android TV (${device.host}:${port})`));
      });
      sock.on('error', reject);
    });

    return { ok: true, protocol: this.id, detail: `Android TV Remote v2 -> keycode ${keyCode} (${command})` };
  }

  async sendText(device, text) {
    if (device.credentials?.transport === 'adb') {
      const target = `${device.host}:${Number(device.port) || 5555}`;
      const escaped = text.replace(/ /g, '%s');
      await execFileAsync('adb', ['-s', target, 'shell', 'input', 'text', escaped]);
      return { ok: true, protocol: this.id, detail: `Texto enviado por ADB (${text.length} caracteres)` };
    }
    throw new Error('Para enviar texto directo a Android TV, activa el transporte ADB o usa el teclado en pantalla con D-Pad.');
  }

  async launchApp(device, packageName) {
    if (device.credentials?.transport === 'adb') {
      const target = `${device.host}:${Number(device.port) || 5555}`;
      await execFileAsync('adb', ['-s', target, 'shell', 'monkey', '-p', packageName, '-c', 'android.intent.category.LEANBACK_LAUNCHER', '1']);
      return { ok: true, protocol: this.id, detail: `App Android TV abierta vía ADB: ${packageName}` };
    }
    throw new Error(`El lanzamiento de paquete ${packageName} requiere transporte ADB habilitado en la TV.`);
  }
}
