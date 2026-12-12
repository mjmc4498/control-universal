import { BaseAdapter } from './base.js';
import { LocalWebSocket } from '../core/ws-client.js';

const SSAP_REGISTER_MANIFEST = {
  manifestVersion: 1,
  appVersion: '1.0.0',
  signed: {
    created: '20261212',
    appId: 'com.controluniversal.app',
    vendorId: 'com.controluniversal',
    localizedAppNames: { '': 'Control Universal' },
    localizedVendorNames: { '': 'Control Universal' },
    permissions: [
      'LAUNCH',
      'LAUNCH_WEBAPP',
      'APP_TO_APP',
      'CLOSE',
      'TEST_OPEN',
      'TEST_PROTECTED',
      'CONTROL_AUDIO',
      'CONTROL_DISPLAY',
      'CONTROL_INPUT_JOYSTICK',
      'CONTROL_INPUT_MEDIA_RECORDING',
      'CONTROL_INPUT_MEDIA_PLAYBACK',
      'CONTROL_INPUT_TV',
      'CONTROL_POWER',
      'READ_APP_STATUS',
      'READ_CURRENT_CHANNEL',
      'READ_INPUT_DEVICE_LIST',
      'READ_NETWORK_STATE',
      'READ_RUNNING_APPS',
      'READ_TV_CHANNEL_LIST',
      'WRITE_NOTIFICATION_TOAST',
      'CONTROL_INPUT_TEXT',
      'CONTROL_MOUSE_AND_KEYBOARD'
    ],
    serial: '202612120001'
  }
};

const SPECIAL_URIS = {
  POWER: 'ssap://system/turnOff',
  POWER_OFF: 'ssap://system/turnOff',
  VOL_UP: 'ssap://audio/volumeUp',
  VOL_DOWN: 'ssap://audio/volumeDown',
  MUTE: 'ssap://audio/setMute',
  CH_UP: 'ssap://tv/channelUp',
  CH_DOWN: 'ssap://tv/channelDown',
  PLAY: 'ssap://media.controls/play',
  PAUSE: 'ssap://media.controls/pause',
  STOP: 'ssap://media.controls/stop',
  REWIND: 'ssap://media.controls/rewind',
  FAST_FORWARD: 'ssap://media.controls/fastForward',
  HOME: { uri: 'ssap://system.launcher/launch', payload: { id: 'com.webos.app.home' } },
  SETTINGS: { uri: 'ssap://system.launcher/launch', payload: { id: 'com.palm.app.settings' } },
  SOURCE: { uri: 'ssap://system.launcher/launch', payload: { id: 'com.webos.app.connectionwizard' } },
  NETFLIX: { uri: 'ssap://system.launcher/launch', payload: { id: 'netflix' } },
  YOUTUBE: { uri: 'ssap://system.launcher/launch', payload: { id: 'youtube.leanback.v4' } },
  PRIME: { uri: 'ssap://system.launcher/launch', payload: { id: 'amazon' } },
  DISNEY: { uri: 'ssap://system.launcher/launch', payload: { id: 'com.disney.disneyplus-prod' } }
};

const POINTER_KEYS = {
  UP: 'UP',
  DOWN: 'DOWN',
  LEFT: 'LEFT',
  RIGHT: 'RIGHT',
  OK: 'ENTER',
  BACK: 'BACK',
  MENU: 'MENU',
  INFO: 'INFO',
  NUM_0: '0',
  NUM_1: '1',
  NUM_2: '2',
  NUM_3: '3',
  NUM_4: '4',
  NUM_5: '5',
  NUM_6: '6',
  NUM_7: '7',
  NUM_8: '8',
  NUM_9: '9',
  COLOR_RED: 'RED',
  COLOR_GREEN: 'GREEN',
  COLOR_YELLOW: 'YELLOW',
  COLOR_BLUE: 'BLUE'
};

/**
 * LG webOS Smart TV adapter via SSAP WebSocket (ws://3000 / wss://3001).
 */
export class LgWebOsAdapter extends BaseAdapter {
  constructor({ store } = {}) {
    super('lg-webos', 'LG webOS (SSAP)');
    this.store = store;
    this.msgCounter = 1;
  }

  #nextId() {
    this.msgCounter += 1;
    return `cu_${this.msgCounter}`;
  }

  async #connectAndRegister(device) {
    if (!device.host) throw new Error('Falta la IP del televisor LG webOS.');
    const port = Number(device.port) || 3000;
    const scheme = port === 3001 ? 'wss' : 'ws';
    const ws = new LocalWebSocket(`${scheme}://${device.host}:${port}`, { rejectUnauthorized: false, timeoutMs: 7000 });
    await ws.connect();

    const regId = this.#nextId();
    const clientKey = device.credentials?.clientKey;

    const registeredKey = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Timeout esperando autorización en LG webOS.')), 15000);
      ws.on('message', (raw) => {
        try {
          const msg = JSON.parse(raw);
          if (msg.id !== regId) return;
          if (msg.type === 'registered') {
            clearTimeout(timer);
            resolve(msg.payload?.['client-key'] || clientKey || null);
          } else if (msg.type === 'error') {
            clearTimeout(timer);
            reject(new Error(msg.error || 'Error registrando Control Universal en LG webOS.'));
          }
        } catch {
          // Ignore non-JSON frames
        }
      });

      ws.send(JSON.stringify({
        type: 'register',
        id: regId,
        payload: {
          pairingType: 'PROMPT',
          ...(clientKey ? { 'client-key': clientKey } : {}),
          manifest: SSAP_REGISTER_MANIFEST
        }
      }));
    });

    if (registeredKey && registeredKey !== clientKey && this.store) {
      await this.store.updateDeviceCredentials(device.id, { clientKey: registeredKey }, true);
      device.credentials = { ...(device.credentials || {}), clientKey: registeredKey };
      device.paired = true;
    }

    return ws;
  }

  async #request(ws, uri, payload = {}) {
    const id = this.#nextId();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => resolve({ id, timeout: true }), 2500);
      const onMsg = (raw) => {
        try {
          const msg = JSON.parse(raw);
          if (msg.id !== id) return;
          clearTimeout(timer);
          ws.off('message', onMsg);
          if (msg.type === 'error') {
            reject(new Error(msg.error || `Error SSAP en ${uri}`));
          } else {
            resolve(msg.payload || {});
          }
        } catch {
          // ignore
        }
      };
      ws.on('message', onMsg);
      ws.send(JSON.stringify({ type: 'request', id, uri, payload }));
    });
  }

  async pair(device) {
    const ws = await this.#connectAndRegister(device);
    try {
      await this.#request(ws, 'ssap://system.notifications/createToast', {
        message: 'Control Universal conectado'
      });
      return {
        paired: true,
        clientKey: device.credentials?.clientKey || null,
        message: 'LG webOS emparejado correctamente.'
      };
    } finally {
      ws.close();
    }
  }

  async sendCommand(device, command) {
    if (command === 'POWER_ON') {
      const wol = await this.wakeOnLan(device);
      return { ok: true, protocol: this.id, detail: `Wake-on-LAN enviado a LG (${device.mac})`, wol };
    }

    const ws = await this.#connectAndRegister(device);
    try {
      if (command === 'MUTE') {
        const current = await this.#request(ws, 'ssap://audio/getMute');
        const nextMute = !(current?.mute === true);
        await this.#request(ws, 'ssap://audio/setMute', { mute: nextMute });
        return { ok: true, protocol: this.id, detail: `LG Mute -> ${nextMute}` };
      }

      if (SPECIAL_URIS[command]) {
        const spec = SPECIAL_URIS[command];
        const uri = typeof spec === 'string' ? spec : spec.uri;
        const payload = typeof spec === 'string' ? {} : spec.payload;
        await this.#request(ws, uri, payload);
        return { ok: true, protocol: this.id, detail: `LG SSAP -> ${uri}` };
      }

      const pointerKey = POINTER_KEYS[command];
      if (!pointerKey) {
        throw new Error(`Comando ${command} no soportado por LG webOS.`);
      }

      const sockRes = await this.#request(ws, 'ssap://com.webos.service.networkinput/getPointerInputSocket');
      if (!sockRes?.socketPath) {
        throw new Error('LG webOS no devolvió socketPath para botones de navegación.');
      }

      const pointerWs = new LocalWebSocket(sockRes.socketPath, { rejectUnauthorized: false, timeoutMs: 4000 });
      await pointerWs.connect();
      try {
        pointerWs.send(`type:button\nname:${pointerKey}\n\n`);
        await new Promise((r) => setTimeout(r, 80));
      } finally {
        pointerWs.close();
      }

      return { ok: true, protocol: this.id, detail: `LG Pointer Key -> ${pointerKey}` };
    } finally {
      ws.close();
    }
  }

  async sendText(device, text) {
    const ws = await this.#connectAndRegister(device);
    try {
      await this.#request(ws, 'ssap://com.webos.service.ime/insertText', {
        text,
        replace: 0
      });
      return { ok: true, protocol: this.id, detail: `Texto enviado a LG webOS (${text.length} caracteres)` };
    } finally {
      ws.close();
    }
  }

  async launchApp(device, appId) {
    const ws = await this.#connectAndRegister(device);
    try {
      await this.#request(ws, 'ssap://system.launcher/launch', { id: appId });
      return { ok: true, protocol: this.id, detail: `LG webOS app lanzada: ${appId}` };
    } finally {
      ws.close();
    }
  }
}
