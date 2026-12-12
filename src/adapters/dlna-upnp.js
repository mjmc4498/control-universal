import { BaseAdapter } from './base.js';
import { localRequest } from '../core/http-client.js';

function soapEnvelope(service, action, bodyXml) {
  return [
    '<?xml version="1.0" encoding="utf-8"?>',
    '<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" s:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/">',
    `<s:Body><u:${action} xmlns:u="${service}">`,
    bodyXml,
    `</u:${action}></s:Body></s:Envelope>`
  ].join('');
}

/**
 * Generic DLNA / UPnP MediaRenderer adapter for Smart TVs without a proprietary driver.
 * Supports Volume, Mute, Play, Pause, Stop across Hisense, Toshiba, Sharp, Skyworth, etc.
 */
export class DlnaUpnpAdapter extends BaseAdapter {
  constructor() {
    super('dlna-upnp', 'DLNA / UPnP Universal');
  }

  async #soapCall(url, service, action, bodyXml) {
    const res = await localRequest(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'text/xml; charset="utf-8"',
        SOAPACTION: `"${service}#${action}"`
      },
      body: soapEnvelope(service, action, bodyXml)
    });
    if (!res.ok) {
      throw new Error(`DLNA ${action} devolvió HTTP ${res.status}`);
    }
    return res.text;
  }

  async sendCommand(device, command) {
    if (!device.host) throw new Error('Falta la IP del televisor DLNA/UPnP.');
    if (command === 'POWER_ON' && device.mac) {
      const wol = await this.wakeOnLan(device);
      return { ok: true, protocol: this.id, detail: `Wake-on-LAN enviado (${device.mac})`, wol };
    }

    const port = Number(device.port) || 1400;
    const rcUrl = device.credentials?.renderingControlUrl || `http://${device.host}:${port}/upnp/control/RenderingControl1`;
    const avUrl = device.credentials?.avTransportUrl || `http://${device.host}:${port}/upnp/control/AVTransport1`;

    const rcService = 'urn:schemas-upnp-org:service:RenderingControl:1';
    const avService = 'urn:schemas-upnp-org:service:AVTransport:1';

    if (command === 'VOL_UP' || command === 'VOL_DOWN') {
      const volText = await this.#soapCall(rcUrl, rcService, 'GetVolume', '<InstanceID>0</InstanceID><Channel>Master</Channel>');
      const match = volText.match(/<CurrentVolume>(\d+)<\/CurrentVolume>/i);
      const current = match ? Number(match[1]) : 20;
      const next = command === 'VOL_UP' ? Math.min(100, current + 3) : Math.max(0, current - 3);
      await this.#soapCall(rcUrl, rcService, 'SetVolume', `<InstanceID>0</InstanceID><Channel>Master</Channel><DesiredVolume>${next}</DesiredVolume>`);
      return { ok: true, protocol: this.id, detail: `DLNA SetVolume -> ${next}` };
    }

    if (command === 'MUTE') {
      const muteText = await this.#soapCall(rcUrl, rcService, 'GetMute', '<InstanceID>0</InstanceID><Channel>Master</Channel>');
      const isMuted = /<CurrentMute>(1|true)<\/CurrentMute>/i.test(muteText);
      const nextMute = isMuted ? 0 : 1;
      await this.#soapCall(rcUrl, rcService, 'SetMute', `<InstanceID>0</InstanceID><Channel>Master</Channel><DesiredMute>${nextMute}</DesiredMute>`);
      return { ok: true, protocol: this.id, detail: `DLNA SetMute -> ${nextMute}` };
    }

    if (command === 'PLAY' || command === 'PAUSE' || command === 'STOP') {
      const action = command === 'PLAY' ? 'Play' : command === 'PAUSE' ? 'Pause' : 'Stop';
      const extra = command === 'PLAY' ? '<Speed>1</Speed>' : '';
      await this.#soapCall(avUrl, avService, action, `<InstanceID>0</InstanceID>${extra}`);
      return { ok: true, protocol: this.id, detail: `DLNA AVTransport -> ${action}` };
    }

    throw new Error(`El estándar DLNA/UPnP solo cubre reproducción y volumen; para botones completos (${command}) usa el protocolo nativo de la marca, puente IR o HDMI-CEC.`);
  }
}
