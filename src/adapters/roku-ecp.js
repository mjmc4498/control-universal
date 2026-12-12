import { BaseAdapter } from './base.js';
import { localRequest } from '../core/http-client.js';

const KEY_MAP = {
  POWER: 'Power',
  POWER_ON: 'PowerOn',
  POWER_OFF: 'PowerOff',
  VOL_UP: 'VolumeUp',
  VOL_DOWN: 'VolumeDown',
  MUTE: 'VolumeMute',
  CH_UP: 'ChannelUp',
  CH_DOWN: 'ChannelDown',
  UP: 'Up',
  DOWN: 'Down',
  LEFT: 'Left',
  RIGHT: 'Right',
  OK: 'Select',
  BACK: 'Back',
  HOME: 'Home',
  MENU: 'Info',
  INFO: 'Info',
  SETTINGS: 'Info',
  SOURCE: 'InputHDMI1',
  PLAY: 'Play',
  PAUSE: 'Play',
  STOP: 'Stop',
  REWIND: 'Rev',
  FAST_FORWARD: 'Fwd'
};

const APP_IDS = {
  NETFLIX: '12',
  YOUTUBE: '837',
  PRIME: '13',
  DISNEY: '291097'
};

/**
 * Roku External Control Protocol (ECP) over HTTP port 8060.
 * Covers Roku TV, TCL Roku, Hisense Roku, Sharp Roku, Insignia, Onn, RCA, etc.
 */
export class RokuEcpAdapter extends BaseAdapter {
  constructor() {
    super('roku-ecp', 'Roku TV / ECP');
  }

  #baseUrl(device) {
    if (!device.host) throw new Error('Falta la IP del televisor Roku.');
    const port = Number(device.port) || 8060;
    return `http://${device.host}:${port}`;
  }

  async sendCommand(device, command) {
    const base = this.#baseUrl(device);

    if (APP_IDS[command]) {
      return this.launchApp(device, APP_IDS[command]);
    }

    if (command.startsWith('NUM_')) {
      const digit = command.replace('NUM_', '');
      const res = await localRequest(`${base}/keypress/Lit_${encodeURIComponent(digit)}`, { method: 'POST' });
      if (!res.ok) throw new Error(`Roku ECP error HTTP ${res.status}`);
      return { ok: true, protocol: this.id, detail: `Roku ECP -> Lit_${digit}` };
    }

    const rokuKey = KEY_MAP[command];
    if (!rokuKey) {
      throw new Error(`Comando ${command} no soportado en Roku ECP.`);
    }

    const res = await localRequest(`${base}/keypress/${encodeURIComponent(rokuKey)}`, { method: 'POST' });
    if (!res.ok) {
      throw new Error(`Roku ECP devolvió HTTP ${res.status} al enviar ${rokuKey}`);
    }
    return { ok: true, protocol: this.id, detail: `Roku ECP -> ${rokuKey}` };
  }

  async sendText(device, text) {
    const base = this.#baseUrl(device);
    for (const ch of text) {
      await localRequest(`${base}/keypress/Lit_${encodeURIComponent(ch)}`, { method: 'POST' });
    }
    return { ok: true, protocol: this.id, detail: `Texto enviado vía Roku ECP (${text.length} caracteres)` };
  }

  async launchApp(device, appId) {
    const base = this.#baseUrl(device);
    const res = await localRequest(`${base}/launch/${encodeURIComponent(appId)}`, { method: 'POST' });
    if (!res.ok) {
      throw new Error(`Roku ECP no pudo abrir app ${appId} (HTTP ${res.status})`);
    }
    return { ok: true, protocol: this.id, detail: `Roku app lanzada: ${appId}` };
  }

  async getStatus(device) {
    if (!device.host) return { online: false, protocol: this.id, paired: true };
    try {
      const res = await localRequest(`${this.#baseUrl(device)}/query/device-info`, { timeoutMs: 2500 });
      return { online: res.ok, protocol: this.id, paired: true, rawInfo: res.text.slice(0, 500) };
    } catch {
      return { online: false, protocol: this.id, paired: true };
    }
  }
}
