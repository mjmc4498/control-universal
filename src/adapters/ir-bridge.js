import net from 'node:net';
import dgram from 'node:dgram';
import { BaseAdapter } from './base.js';
import { localRequest } from '../core/http-client.js';
import { encodeIrCommand } from '../ir/encoder.js';

/**
 * Universal Infrared (IR) Bridge Adapter.
 * Supports ESPHome HTTP, Tasmota HTTP, Broadlink UDP, LIRC TCP, and custom Webhook emitters.
 * Covers vintage, CRT, hotel, and non-networked TVs of any brand or model.
 */
export class IrBridgeAdapter extends BaseAdapter {
  constructor({ store } = {}) {
    super('ir-bridge', 'Puente Infrarrojo (IR Universal)');
    this.store = store;
  }

  #resolveHub(device) {
    const hubs = this.store?.listIrHubs?.() || [];
    if (device.irHubId) {
      return hubs.find((h) => h.id === device.irHubId) || null;
    }
    return hubs[0] || null;
  }

  async pair(device) {
    const hub = this.#resolveHub(device);
    if (!hub) {
      return {
        paired: false,
        requiresIrHub: true,
        message: 'Agrega un emisor IR (Broadlink RM, ESPHome, Tasmota o LIRC) en la sección "Puentes IR / HDMI" para transmitir señales infrarrojas físicas.'
      };
    }
    return { paired: true, message: `TV enlazado al emisor IR "${hub.name}" (${hub.driver}).` };
  }

  async sendCommand(device, command) {
    const encoded = encodeIrCommand(device.irProfile || device.brand || 'nec_generic', command);
    if (!encoded) {
      throw new Error(`No hay código IR definido para el comando ${command} en el perfil ${device.irProfile || 'nec_generic'}.`);
    }

    const hub = this.#resolveHub(device);
    if (!hub) {
      return {
        ok: true,
        simulatedTransmission: true,
        protocol: this.id,
        detail: `Código IR generado (${encoded.protocol} ${encoded.codeHex}) — Configura un Hub IR (Broadlink/ESPHome/Tasmota/LIRC) para emisión física`,
        irFrame: encoded
      };
    }

    if (hub.driver === 'esphome-http') {
      const url = hub.endpoint || `http://${hub.host}:${hub.port || 80}/service/remote_transmitter/transmit_raw`;
      const res = await localRequest(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: {
          code: encoded.rawTimings.map((v, i) => (i % 2 === 0 ? v : -v)),
          carrier_frequency: encoded.carrierHz
        }
      });
      if (!res.ok) throw new Error(`ESPHome IR devolvió HTTP ${res.status}`);
      return { ok: true, protocol: this.id, detail: `ESPHome IR -> ${encoded.protocol} ${encoded.codeHex}`, irFrame: encoded };
    }

    if (hub.driver === 'tasmota-http') {
      const payload = encodeURIComponent(JSON.stringify({
        Protocol: encoded.protocol,
        Bits: 32,
        Data: encoded.codeHex
      }));
      const url = `http://${hub.host}:${hub.port || 80}/cm?cmnd=IRsend%20${payload}`;
      const res = await localRequest(url, { method: 'GET' });
      if (!res.ok) throw new Error(`Tasmota IR devolvió HTTP ${res.status}`);
      return { ok: true, protocol: this.id, detail: `Tasmota IRsend -> ${encoded.codeHex}`, irFrame: encoded };
    }

    if (hub.driver === 'lirc-tcp') {
      await new Promise((resolve, reject) => {
        const sock = net.connect({ host: hub.host || '127.0.0.1', port: Number(hub.port) || 8765, timeout: 3000 }, () => {
          sock.write(`SEND_ONCE ${encoded.profile} KEY_${command}\n`, () => {
            sock.end();
            resolve();
          });
        });
        sock.on('timeout', () => {
          sock.destroy();
          reject(new Error('Timeout conectando a LIRC TCP.'));
        });
        sock.on('error', reject);
      });
      return { ok: true, protocol: this.id, detail: `LIRC SEND_ONCE ${encoded.profile} KEY_${command}`, irFrame: encoded };
    }

    if (hub.driver === 'broadlink') {
      const buf = Buffer.from(encoded.broadlinkHex, 'hex');
      await new Promise((resolve, reject) => {
        const sock = dgram.createSocket('udp4');
        sock.send(buf, 0, buf.length, Number(hub.port) || 80, hub.host, (err) => {
          sock.close();
          if (err) return reject(err);
          resolve();
        });
      });
      return { ok: true, protocol: this.id, detail: `Broadlink UDP IR -> ${encoded.protocol} ${encoded.codeHex}`, irFrame: encoded };
    }

    if (hub.driver === 'webhook') {
      const targetUrl = hub.endpoint || `http://${hub.host}:${hub.port || 8080}/ir/send`;
      const res = await localRequest(targetUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: { brand: device.brand, command, ...encoded }
      });
      if (!res.ok) throw new Error(`Webhook IR devolvió HTTP ${res.status}`);
      return { ok: true, protocol: this.id, detail: `Webhook IR -> ${encoded.codeHex}`, irFrame: encoded };
    }

    throw new Error(`Driver IR no reconocido: ${hub.driver}`);
  }
}
