import { BaseAdapter } from './base.js';
import { localRequest } from '../core/http-client.js';

const KEY_MAP = {
  POWER: 'NRC_POWER-ONOFF',
  POWER_OFF: 'NRC_POWER-ONOFF',
  VOL_UP: 'NRC_VOLUP-ONOFF',
  VOL_DOWN: 'NRC_VOLDOWN-ONOFF',
  MUTE: 'NRC_MUTE-ONOFF',
  CH_UP: 'NRC_CH_UP-ONOFF',
  CH_DOWN: 'NRC_CH_DOWN-ONOFF',
  UP: 'NRC_UP-ONOFF',
  DOWN: 'NRC_DOWN-ONOFF',
  LEFT: 'NRC_LEFT-ONOFF',
  RIGHT: 'NRC_RIGHT-ONOFF',
  OK: 'NRC_ENTER-ONOFF',
  BACK: 'NRC_RETURN-ONOFF',
  HOME: 'NRC_HOME-ONOFF',
  MENU: 'NRC_MENU-ONOFF',
  SOURCE: 'NRC_CHG_INPUT-ONOFF',
  INFO: 'NRC_INFO-ONOFF',
  PLAY: 'NRC_PLAY-ONOFF',
  PAUSE: 'NRC_PAUSE-ONOFF',
  STOP: 'NRC_STOP-ONOFF',
  REWIND: 'NRC_REW-ONOFF',
  FAST_FORWARD: 'NRC_FF-ONOFF',
  NUM_0: 'NRC_D0-ONOFF',
  NUM_1: 'NRC_D1-ONOFF',
  NUM_2: 'NRC_D2-ONOFF',
  NUM_3: 'NRC_D3-ONOFF',
  NUM_4: 'NRC_D4-ONOFF',
  NUM_5: 'NRC_D5-ONOFF',
  NUM_6: 'NRC_D6-ONOFF',
  NUM_7: 'NRC_D7-ONOFF',
  NUM_8: 'NRC_D8-ONOFF',
  NUM_9: 'NRC_D9-ONOFF',
  COLOR_RED: 'NRC_RED-ONOFF',
  COLOR_GREEN: 'NRC_GREEN-ONOFF',
  COLOR_YELLOW: 'NRC_YELLOW-ONOFF',
  COLOR_BLUE: 'NRC_BLUE-ONOFF'
};

/**
 * Panasonic Viera SOAP Network Remote Control (port 55000).
 */
export class PanasonicVieraAdapter extends BaseAdapter {
  constructor() {
    super('panasonic-viera', 'Panasonic Viera');
  }

  async sendCommand(device, command) {
    if (!device.host) throw new Error('Falta la IP del televisor Panasonic Viera.');
    if (command === 'POWER_ON' && device.mac) {
      const wol = await this.wakeOnLan(device);
      return { ok: true, protocol: this.id, detail: `Wake-on-LAN enviado a Panasonic (${device.mac})`, wol };
    }

    const key = KEY_MAP[command];
    if (!key) throw new Error(`Comando ${command} no soportado en Panasonic Viera.`);
    const port = Number(device.port) || 55000;

    const soap = [
      '<?xml version="1.0" encoding="utf-8"?>',
      '<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" s:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/">',
      '<s:Body><u:X_SendKey xmlns:u="urn:panasonic-com:service:p00NetworkControl:1">',
      `<X_KeyEvent>${key}</X_KeyEvent>`,
      '</u:X_SendKey></s:Body></s:Envelope>'
    ].join('');

    const res = await localRequest(`http://${device.host}:${port}/nrc/control_0`, {
      method: 'POST',
      headers: {
        'Content-Type': 'text/xml; charset="utf-8"',
        SOAPACTION: '"urn:panasonic-com:service:p00NetworkControl:1#X_SendKey"'
      },
      body: soap
    });

    if (!res.ok) throw new Error(`Panasonic Viera error HTTP ${res.status}`);
    return { ok: true, protocol: this.id, detail: `Panasonic Viera -> ${key}` };
  }
}
