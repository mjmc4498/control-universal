import { BaseAdapter } from './base.js';
import { localRequest } from '../core/http-client.js';

// Vizio SmartCast key codes: [CODESET, CODE]
const KEY_MAP = {
  POWER: [11, 2],
  POWER_ON: [11, 1],
  POWER_OFF: [11, 0],
  VOL_UP: [5, 1],
  VOL_DOWN: [5, 0],
  MUTE: [5, 4],
  CH_UP: [8, 1],
  CH_DOWN: [8, 0],
  UP: [3, 8],
  DOWN: [3, 0],
  LEFT: [3, 1],
  RIGHT: [3, 7],
  OK: [3, 2],
  BACK: [4, 0],
  HOME: [4, 3],
  MENU: [4, 8],
  SOURCE: [7, 1],
  INFO: [4, 6],
  PLAY: [2, 3],
  PAUSE: [2, 2],
  STOP: [2, 4],
  REWIND: [2, 1],
  FAST_FORWARD: [2, 0]
};

/**
 * Vizio SmartCast HTTPS REST API (port 7345 or 9000).
 */
export class VizioSmartCastAdapter extends BaseAdapter {
  constructor({ store } = {}) {
    super('vizio-smartcast', 'Vizio SmartCast');
    this.store = store;
  }

  #baseUrl(device) {
    if (!device.host) throw new Error('Falta la IP del televisor Vizio.');
    const port = Number(device.port) || 7345;
    return `https://${device.host}:${port}`;
  }

  async pair(device, { pin } = {}) {
    const base = this.#baseUrl(device);
    if (!pin) {
      const start = await localRequest(`${base}/pairing/start`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: { DEVICE_ID: 'control_universal_1', DEVICE_NAME: 'Control Universal' }
      });
      if (!start.ok) {
        throw new Error(`Vizio SmartCast no inició emparejamiento (HTTP ${start.status}).`);
      }
      const challengeToken = start.json?.ITEM?.PAIRING_REQ_TOKEN;
      if (challengeToken && this.store) {
        await this.store.updateDeviceCredentials(device.id, { pairingReqToken: challengeToken }, false);
      }
      return {
        paired: false,
        requiresPin: true,
        pairingReqToken: challengeToken,
        message: 'Introduce el código PIN de 4 dígitos mostrado en tu TV Vizio.'
      };
    }

    const reqToken = device.credentials?.pairingReqToken;
    const res = await localRequest(`${base}/pairing/pair`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: {
        DEVICE_ID: 'control_universal_1',
        CHALLENGE_TYPE: 1,
        RESPONSE_VALUE: String(pin),
        PAIRING_REQ_TOKEN: reqToken
      }
    });

    const authToken = res.json?.ITEM?.AUTH_TOKEN;
    if (!res.ok || !authToken) {
      throw new Error('PIN rechazado por Vizio SmartCast.');
    }

    if (this.store) {
      await this.store.updateDeviceCredentials(device.id, { authToken }, true);
    }
    device.credentials = { ...(device.credentials || {}), authToken };
    device.paired = true;
    return { paired: true, message: 'Vizio SmartCast emparejado.' };
  }

  async sendCommand(device, command) {
    const mapped = KEY_MAP[command];
    if (!mapped) {
      throw new Error(`Comando ${command} no soportado en Vizio SmartCast.`);
    }
    const [codeset, code] = mapped;
    const headers = { 'Content-Type': 'application/json' };
    if (device.credentials?.authToken) {
      headers.AUTH = device.credentials.authToken;
    }

    const res = await localRequest(`${this.#baseUrl(device)}/key_command/`, {
      method: 'PUT',
      headers,
      body: {
        KEYLIST: [{ CODESET: codeset, CODE: code, ACTION: 'KEYPRESS' }]
      }
    });

    if (!res.ok) {
      throw new Error(`Vizio SmartCast error HTTP ${res.status}. Empareja con PIN primero.`);
    }
    return { ok: true, protocol: this.id, detail: `Vizio SmartCast -> [${codeset}, ${code}]` };
  }
}
