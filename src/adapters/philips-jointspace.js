import { BaseAdapter } from './base.js';
import { localRequest } from '../core/http-client.js';

const KEY_MAP = {
  POWER: 'Standby',
  POWER_OFF: 'Standby',
  VOL_UP: 'VolumeUp',
  VOL_DOWN: 'VolumeDown',
  MUTE: 'Mute',
  CH_UP: 'ChannelStepUp',
  CH_DOWN: 'ChannelStepDown',
  UP: 'CursorUp',
  DOWN: 'CursorDown',
  LEFT: 'CursorLeft',
  RIGHT: 'CursorRight',
  OK: 'Confirm',
  BACK: 'Back',
  HOME: 'Home',
  MENU: 'Options',
  SOURCE: 'Source',
  INFO: 'Info',
  SETTINGS: 'Options',
  PLAY: 'Play',
  PAUSE: 'Pause',
  STOP: 'Stop',
  REWIND: 'Rewind',
  FAST_FORWARD: 'FastForward',
  NUM_0: 'Digit0',
  NUM_1: 'Digit1',
  NUM_2: 'Digit2',
  NUM_3: 'Digit3',
  NUM_4: 'Digit4',
  NUM_5: 'Digit5',
  NUM_6: 'Digit6',
  NUM_7: 'Digit7',
  NUM_8: 'Digit8',
  NUM_9: 'Digit9',
  COLOR_RED: 'RedColour',
  COLOR_GREEN: 'GreenColour',
  COLOR_YELLOW: 'YellowColour',
  COLOR_BLUE: 'BlueColour'
};

/**
 * Philips JointSpace REST API (v1 HTTP port 1925 / v6 HTTPS port 1926).
 */
export class PhilipsJointSpaceAdapter extends BaseAdapter {
  constructor() {
    super('philips-jointspace', 'Philips JointSpace');
  }

  #baseUrl(device) {
    if (!device.host) throw new Error('Falta la IP del televisor Philips.');
    const port = Number(device.port) || 1925;
    const scheme = port === 1926 ? 'https' : 'http';
    const apiVersion = port === 1926 ? '6' : '1';
    return `${scheme}://${device.host}:${port}/${apiVersion}`;
  }

  async sendCommand(device, command) {
    if (command === 'POWER_ON' && device.mac) {
      const wol = await this.wakeOnLan(device);
      return { ok: true, protocol: this.id, detail: `Wake-on-LAN enviado a Philips (${device.mac})`, wol };
    }
    const key = KEY_MAP[command];
    if (!key) throw new Error(`Comando ${command} no soportado en Philips JointSpace.`);

    const res = await localRequest(`${this.#baseUrl(device)}/input/key`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: { key }
    });
    if (!res.ok) throw new Error(`Philips JointSpace devolvió HTTP ${res.status}`);
    return { ok: true, protocol: this.id, detail: `Philips JointSpace -> ${key}` };
  }
}
