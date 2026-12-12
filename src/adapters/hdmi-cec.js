import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { BaseAdapter } from './base.js';
import { localRequest } from '../core/http-client.js';

const execFileAsync = promisify(execFile);

const CEC_KEY_CODES = {
  OK: '00',
  UP: '01',
  DOWN: '02',
  LEFT: '03',
  RIGHT: '04',
  MENU: '09',
  BACK: '0D',
  NUM_0: '20',
  NUM_1: '21',
  NUM_2: '22',
  NUM_3: '23',
  NUM_4: '24',
  NUM_5: '25',
  NUM_6: '26',
  NUM_7: '27',
  NUM_8: '28',
  NUM_9: '29',
  CH_UP: '30',
  CH_DOWN: '31',
  VOL_UP: '41',
  VOL_DOWN: '42',
  MUTE: '43',
  PLAY: '44',
  STOP: '45',
  PAUSE: '46',
  REWIND: '48',
  FAST_FORWARD: '49'
};

/**
 * HDMI-CEC Bridge Adapter.
 * Works with any TV connected over HDMI (even non-Smart TVs without Wi-Fi)
 * via local `cec-client` (libCEC) or a remote HTTP CEC bridge (e.g. Raspberry Pi).
 */
export class HdmiCecAdapter extends BaseAdapter {
  constructor() {
    super('hdmi-cec', 'HDMI-CEC Universal');
  }

  #buildCecLine(command) {
    if (command === 'POWER_ON') return 'on 0';
    if (command === 'POWER_OFF' || command === 'POWER') return 'standby 0';
    if (command === 'SOURCE' || command === 'HOME') return 'as';
    const code = CEC_KEY_CODES[command];
    if (!code) {
      throw new Error(`Comando ${command} no mapeado a código HDMI-CEC.`);
    }
    return `tx 10:44:${code}`;
  }

  async sendCommand(device, command) {
    const cecLine = this.#buildCecLine(command);

    // If a remote HDMI-CEC HTTP bridge host is configured (e.g. Raspberry Pi behind TV)
    if (device.host && device.host !== '127.0.0.1' && device.host !== 'localhost') {
      const port = Number(device.port) || 5050;
      const res = await localRequest(`http://${device.host}:${port}/cec`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: { command: cecLine, rawCommand: command }
      });
      if (!res.ok) {
        throw new Error(`Puente HDMI-CEC remoto devolvió HTTP ${res.status}`);
      }
      return { ok: true, protocol: this.id, detail: `HDMI-CEC remoto (${device.host}) -> ${cecLine}` };
    }

    try {
      await execFileAsync('sh', ['-c', `printf '%s\\n' "${cecLine}" | cec-client -s -d 1`], { timeout: 4000 });
      return { ok: true, protocol: this.id, detail: `HDMI-CEC local -> ${cecLine}` };
    } catch (err) {
      throw new Error(`cec-client no disponible localmente o sin adaptador HDMI-CEC (${err.message}). Puedes apuntar a una Raspberry Pi puente HDMI-CEC por IP.`);
    }
  }
}
