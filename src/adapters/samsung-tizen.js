import { BaseAdapter } from './base.js';
import { LocalWebSocket } from '../core/ws-client.js';
import { localRequest } from '../core/http-client.js';

const KEY_MAP = {
  POWER: 'KEY_POWER',
  POWER_OFF: 'KEY_POWEROFF',
  VOL_UP: 'KEY_VOLUP',
  VOL_DOWN: 'KEY_VOLDOWN',
  MUTE: 'KEY_MUTE',
  CH_UP: 'KEY_CHUP',
  CH_DOWN: 'KEY_CHDOWN',
  UP: 'KEY_UP',
  DOWN: 'KEY_DOWN',
  LEFT: 'KEY_LEFT',
  RIGHT: 'KEY_RIGHT',
  OK: 'KEY_ENTER',
  BACK: 'KEY_RETURN',
  HOME: 'KEY_HOME',
  MENU: 'KEY_MENU',
  SOURCE: 'KEY_SOURCE',
  INFO: 'KEY_INFO',
  SETTINGS: 'KEY_TOOLS',
  PLAY: 'KEY_PLAY',
  PAUSE: 'KEY_PAUSE',
  STOP: 'KEY_STOP',
  REWIND: 'KEY_REWIND',
  FAST_FORWARD: 'KEY_FF',
  NUM_0: 'KEY_0',
  NUM_1: 'KEY_1',
  NUM_2: 'KEY_2',
  NUM_3: 'KEY_3',
  NUM_4: 'KEY_4',
  NUM_5: 'KEY_5',
  NUM_6: 'KEY_6',
  NUM_7: 'KEY_7',
  NUM_8: 'KEY_8',
  NUM_9: 'KEY_9',
  COLOR_RED: 'KEY_RED',
  COLOR_GREEN: 'KEY_GREEN',
  COLOR_YELLOW: 'KEY_YELLOW',
  COLOR_BLUE: 'KEY_BLUE'
};

const APP_IDS = {
  NETFLIX: '11101200001',
  YOUTUBE: '111299001912',
  PRIME: '3201512006785',
  DISNEY: '3201901017640'
};

/**
 * Samsung Smart TV (Tizen 2016+) adapter over WebSocket ws://8001 / wss://8002.
 */
export class SamsungTizenAdapter extends BaseAdapter {
  constructor({ store } = {}) {
    super('samsung-tizen', 'Samsung Smart TV (Tizen)');
    this.store = store;
  }

  #buildWsUrl(device) {
    const port = Number(device.port) || 8002;
    const scheme = port === 8001 ? 'ws' : 'wss';
    const appName = Buffer.from('Control Universal').toString('base64');
    const tokenPart = device.credentials?.token ? `&token=${encodeURIComponent(device.credentials.token)}` : '';
    return `${scheme}://${device.host}:${port}/api/v2/channels/samsung.remote.control?name=${appName}${tokenPart}`;
  }

  async #openAndConnect(device) {
    if (!device.host) throw new Error('Falta la IP del televisor Samsung.');
    const ws = new LocalWebSocket(this.#buildWsUrl(device), { rejectUnauthorized: false, timeoutMs: 6000 });
    await ws.connect();

    const token = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => resolve(device.credentials?.token || null), 2500);
      ws.on('message', (raw) => {
        try {
          const msg = JSON.parse(raw);
          if (msg.event === 'ms.channel.connect') {
            clearTimeout(timer);
            resolve(msg.data?.token || device.credentials?.token || null);
          } else if (msg.event === 'ms.channel.unauthorized') {
            clearTimeout(timer);
            reject(new Error('Samsung TV rechazó el emparejamiento. Acepta "Control Universal" en la pantalla del TV.'));
          }
        } catch {
          // Ignore non-JSON frames
        }
      });
    });

    if (token && token !== device.credentials?.token && this.store) {
      await this.store.updateDeviceCredentials(device.id, { token }, true);
      device.credentials = { ...(device.credentials || {}), token };
      device.paired = true;
    }

    return ws;
  }

  async pair(device) {
    const ws = await this.#openAndConnect(device);
    ws.close();
    return {
      paired: true,
      token: device.credentials?.token || null,
      message: 'Conectado con Samsung TV. Si aparece un aviso en tu TV, pulsa "Permitir".'
    };
  }

  async sendCommand(device, command) {
    if (command === 'POWER_ON') {
      const wol = await this.wakeOnLan(device);
      return { ok: true, protocol: this.id, detail: `Wake-on-LAN enviado a ${device.mac}`, wol };
    }

    if (APP_IDS[command]) {
      return this.launchApp(device, APP_IDS[command]);
    }

    const samsungKey = KEY_MAP[command];
    if (!samsungKey) {
      throw new Error(`Comando ${command} no mapeado para Samsung Tizen.`);
    }

    const ws = await this.#openAndConnect(device);
    try {
      ws.send(JSON.stringify({
        method: 'ms.remote.control',
        params: {
          Cmd: 'Click',
          DataOfCmd: samsungKey,
          Option: 'false',
          TypeOfRemote: 'SendRemoteKey'
        }
      }));
      await new Promise((r) => setTimeout(r, 120));
      return { ok: true, protocol: this.id, detail: `Samsung WS -> ${samsungKey}` };
    } finally {
      ws.close();
    }
  }

  async sendText(device, text) {
    const ws = await this.#openAndConnect(device);
    try {
      ws.send(JSON.stringify({
        method: 'ms.remote.control',
        params: {
          Cmd: Buffer.from(text, 'utf8').toString('base64'),
          DataOfCmd: 'base64',
          TypeOfRemote: 'SendInputString'
        }
      }));
      await new Promise((r) => setTimeout(r, 120));
      return { ok: true, protocol: this.id, detail: `Texto enviado a Samsung TV (${text.length} caracteres)` };
    } finally {
      ws.close();
    }
  }

  async launchApp(device, appId) {
    const res = await localRequest(`http://${device.host}:8001/api/v2/applications/${encodeURIComponent(appId)}`, {
      method: 'POST',
      timeoutMs: 4000
    });
    if (!res.ok) {
      throw new Error(`Samsung no pudo abrir la app ${appId} (HTTP ${res.status})`);
    }
    return { ok: true, protocol: this.id, detail: `Samsung app lanzada: ${appId}` };
  }

  async getStatus(device) {
    if (!device.host) return { online: false, protocol: this.id, paired: false };
    try {
      const res = await localRequest(`http://${device.host}:8001/api/v2/`, { timeoutMs: 2500 });
      return {
        online: res.ok,
        protocol: this.id,
        paired: Boolean(device.paired),
        info: res.json?.device || null
      };
    } catch {
      return { online: false, protocol: this.id, paired: Boolean(device.paired) };
    }
  }
}
