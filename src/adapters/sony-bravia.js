import { BaseAdapter } from './base.js';
import { localRequest } from '../core/http-client.js';

const IRCC_CODES = {
  POWER: 'AAAAAQAAAAEAAAAVAw==',
  POWER_ON: 'AAAAAQAAAAEAAAAuAw==',
  POWER_OFF: 'AAAAAQAAAAEAAAAvAw==',
  VOL_UP: 'AAAAAQAAAAEAAAASAw==',
  VOL_DOWN: 'AAAAAQAAAAEAAAATAw==',
  MUTE: 'AAAAAQAAAAEAAAAUAw==',
  CH_UP: 'AAAAAQAAAAEAAAAQAw==',
  CH_DOWN: 'AAAAAQAAAAEAAAARAw==',
  UP: 'AAAAAQAAAAEAAAB0Aw==',
  DOWN: 'AAAAAQAAAAEAAAB1Aw==',
  LEFT: 'AAAAAQAAAAEAAAAlAw==',
  RIGHT: 'AAAAAQAAAAEAAAAzAw==',
  OK: 'AAAAAQAAAAEAAABlAw==',
  BACK: 'AAAAAgAAAJcAAAAjAw==',
  HOME: 'AAAAAQAAAAEAAABgAw==',
  MENU: 'AAAAAQAAAAEAAABgAw==',
  SOURCE: 'AAAAAQAAAAEAAAAlAw==',
  INFO: 'AAAAAQAAAAEAAAA6Aw==',
  SETTINGS: 'AAAAAgAAAJcAAAA2Aw==',
  PLAY: 'AAAAAgAAAJcAAAAaAw==',
  PAUSE: 'AAAAAgAAAJcAAAAZAw==',
  STOP: 'AAAAAgAAAJcAAAAYAw==',
  REWIND: 'AAAAAgAAAJcAAAAbAw==',
  FAST_FORWARD: 'AAAAAgAAAJcAAAAcAw==',
  NUM_0: 'AAAAAQAAAAEAAAAJAw==',
  NUM_1: 'AAAAAQAAAAEAAAAAAw==',
  NUM_2: 'AAAAAQAAAAEAAAABAw==',
  NUM_3: 'AAAAAQAAAAEAAAACAw==',
  NUM_4: 'AAAAAQAAAAEAAAADAw==',
  NUM_5: 'AAAAAQAAAAEAAAAEAw==',
  NUM_6: 'AAAAAQAAAAEAAAAFAw==',
  NUM_7: 'AAAAAQAAAAEAAAAGAw==',
  NUM_8: 'AAAAAQAAAAEAAAAHAw==',
  NUM_9: 'AAAAAQAAAAEAAAAIAw==',
  COLOR_RED: 'AAAAAgAAAJcAAAAlAw==',
  COLOR_GREEN: 'AAAAAgAAAJcAAAAmAw==',
  COLOR_YELLOW: 'AAAAAgAAAJcAAAAnAw==',
  COLOR_BLUE: 'AAAAAgAAAJcAAAAkAw==',
  NETFLIX: 'AAAAAgAAABoAAAB8Aw==',
  YOUTUBE: 'AAAAAgAAAMQAAABHAw=='
};

/**
 * Sony Bravia REST JSON-RPC + IRCC-IP SOAP adapter (port 80).
 * Supports Pre-Shared Key (PSK) via X-Auth-PSK or PIN/cookie pairing.
 */
export class SonyBraviaAdapter extends BaseAdapter {
  constructor({ store } = {}) {
    super('sony-bravia', 'Sony Bravia (REST / IRCC-IP)');
    this.store = store;
  }

  #headers(device) {
    const headers = {};
    if (device.credentials?.psk) {
      headers['X-Auth-PSK'] = device.credentials.psk;
    }
    if (device.credentials?.cookie) {
      headers.Cookie = device.credentials.cookie;
    }
    return headers;
  }

  async pair(device, { psk, pin } = {}) {
    if (!device.host) throw new Error('Falta la IP del televisor Sony Bravia.');
    const port = Number(device.port) || 80;

    if (psk) {
      if (this.store) {
        await this.store.updateDeviceCredentials(device.id, { psk }, true);
      }
      device.credentials = { ...(device.credentials || {}), psk };
      device.paired = true;
      return { paired: true, message: 'Clave PSK de Sony Bravia guardada.' };
    }

    const authHeaders = { 'Content-Type': 'application/json' };
    if (pin) {
      authHeaders.Authorization = `Basic ${Buffer.from(`:${pin}`).toString('base64')}`;
    }

    const res = await localRequest(`http://${device.host}:${port}/sony/accessControl`, {
      method: 'POST',
      headers: authHeaders,
      body: {
        id: 8,
        method: 'actRegister',
        version: '1.0',
        params: [
          { clientid: 'ControlUniversal:1', nickname: 'Control Universal', level: 'private' },
          [{ value: 'yes', function: 'WOL' }]
        ]
      }
    });

    if (res.status === 401 && !pin) {
      return {
        paired: false,
        requiresPin: true,
        message: 'Introduce el código PIN de 4 dígitos que aparece en la pantalla del Sony Bravia.'
      };
    }

    const setCookie = res.headers['set-cookie'];
    const cookie = Array.isArray(setCookie) ? setCookie.map((c) => c.split(';')[0]).join('; ') : setCookie;
    if (res.ok && cookie && this.store) {
      await this.store.updateDeviceCredentials(device.id, { cookie }, true);
      device.credentials = { ...(device.credentials || {}), cookie };
      device.paired = true;
    }
    if (!res.ok) {
      throw new Error(`Sony Bravia devolvió HTTP ${res.status}. Usa PSK o el PIN mostrado en TV.`);
    }
    return { paired: true, message: 'Sony Bravia emparejado correctamente.' };
  }

  async sendCommand(device, command) {
    if (!device.host) throw new Error('Falta la IP del televisor Sony Bravia.');
    const port = Number(device.port) || 80;

    if (command === 'POWER_ON') {
      if (device.mac) {
        const wol = await this.wakeOnLan(device);
        return { ok: true, protocol: this.id, detail: `Wake-on-LAN enviado a Sony (${device.mac})`, wol };
      }
      await localRequest(`http://${device.host}:${port}/sony/system`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...this.#headers(device) },
        body: { id: 1, method: 'setPowerStatus', version: '1.0', params: [{ status: true }] }
      });
      return { ok: true, protocol: this.id, detail: 'Sony setPowerStatus(true)' };
    }

    const ircc = IRCC_CODES[command];
    if (!ircc) {
      throw new Error(`Comando ${command} no mapeado en Sony Bravia IRCC.`);
    }

    const soap = [
      '<?xml version="1.0"?>',
      '<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" s:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/">',
      '<s:Body><u:X_SendIRCC xmlns:u="urn:schemas-sony-com:service:IRCC:1">',
      `<IRCCCode>${ircc}</IRCCCode>`,
      '</u:X_SendIRCC></s:Body></s:Envelope>'
    ].join('');

    const res = await localRequest(`http://${device.host}:${port}/sony/ircc`, {
      method: 'POST',
      headers: {
        'Content-Type': 'text/xml; charset=UTF-8',
        SOAPACTION: '"urn:schemas-sony-com:service:IRCC:1#X_SendIRCC"',
        ...this.#headers(device)
      },
      body: soap
    });

    if (!res.ok) {
      throw new Error(`Sony IRCC rechazado (HTTP ${res.status}). Verifica la PSK o el PIN.`);
    }

    return { ok: true, protocol: this.id, detail: `Sony IRCC -> ${command}` };
  }

  async getStatus(device) {
    if (!device.host) return { online: false, protocol: this.id, paired: Boolean(device.paired) };
    const port = Number(device.port) || 80;
    try {
      const res = await localRequest(`http://${device.host}:${port}/sony/system`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...this.#headers(device) },
        body: { id: 1, method: 'getPowerStatus', version: '1.0', params: [] },
        timeoutMs: 2500
      });
      return {
        online: res.ok,
        protocol: this.id,
        paired: Boolean(device.paired),
        power: res.json?.result?.[0]?.status || null
      };
    } catch {
      return { online: false, protocol: this.id, paired: Boolean(device.paired) };
    }
  }
}
