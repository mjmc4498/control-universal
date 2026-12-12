import { BaseAdapter } from './base.js';

const APP_LABELS = {
  NETFLIX: 'Netflix',
  YOUTUBE: 'YouTube',
  PRIME: 'Prime Video',
  DISNEY: 'Disney+'
};

const INPUTS = ['HDMI 1 (Consola)', 'HDMI 2 (Decodificador)', 'HDMI 3 (ARC)', 'TV TDT', 'USB Media'];

/**
 * Stateful virtual TV so users can immediately test Control Universal without
 * having a physical TV on the current machine's network.
 */
export class VirtualDemoAdapter extends BaseAdapter {
  constructor() {
    super('virtual-demo', 'Simulador OmniTV');
    this.states = new Map();
  }

  #getState(device) {
    if (!this.states.has(device.id)) {
      this.states.set(device.id, {
        power: true,
        volume: 24,
        muted: false,
        channel: 7,
        inputIndex: 0,
        activeApp: 'Inicio Smart Hub',
        playback: 'paused',
        lastCommand: 'READY',
        lastText: '',
        updatedAt: new Date().toISOString()
      });
    }
    return this.states.get(device.id);
  }

  async pair(device) {
    const state = this.#getState(device);
    return { paired: true, state, message: 'TV Demo emparejado al instante.' };
  }

  async sendCommand(device, command) {
    const s = this.#getState(device);
    s.lastCommand = command;
    s.updatedAt = new Date().toISOString();

    if (command === 'POWER') s.power = !s.power;
    else if (command === 'POWER_ON') s.power = true;
    else if (command === 'POWER_OFF') s.power = false;
    else if (!s.power) {
      return {
        ok: true,
        protocol: this.id,
        detail: `TV Demo apagada; comando ${command} ignorado hasta encender.`,
        state: { ...s }
      };
    }

    switch (command) {
      case 'VOL_UP':
        s.muted = false;
        s.volume = Math.min(100, s.volume + 2);
        break;
      case 'VOL_DOWN':
        s.muted = false;
        s.volume = Math.max(0, s.volume - 2);
        break;
      case 'MUTE':
        s.muted = !s.muted;
        break;
      case 'CH_UP':
        s.activeApp = 'TV En Vivo';
        s.channel = s.channel >= 999 ? 1 : s.channel + 1;
        break;
      case 'CH_DOWN':
        s.activeApp = 'TV En Vivo';
        s.channel = s.channel <= 1 ? 999 : s.channel - 1;
        break;
      case 'SOURCE':
        s.inputIndex = (s.inputIndex + 1) % INPUTS.length;
        s.activeApp = INPUTS[s.inputIndex];
        break;
      case 'HOME':
        s.activeApp = 'Inicio Smart Hub';
        break;
      case 'MENU':
      case 'SETTINGS':
        s.activeApp = 'Ajustes del Sistema';
        break;
      case 'PLAY':
        s.playback = 'playing';
        break;
      case 'PAUSE':
        s.playback = 'paused';
        break;
      case 'STOP':
        s.playback = 'stopped';
        break;
      case 'NETFLIX':
      case 'YOUTUBE':
      case 'PRIME':
      case 'DISNEY':
        s.activeApp = APP_LABELS[command];
        s.playback = 'playing';
        break;
      default:
        if (command.startsWith('NUM_')) {
          const digit = Number(command.replace('NUM_', ''));
          s.activeApp = 'TV En Vivo';
          s.channel = digit === 0 ? 10 : digit;
        }
        break;
    }

    return {
      ok: true,
      protocol: this.id,
      detail: `OmniTV ejecutó ${command} (${s.power ? `Vol ${s.volume}% · ${s.activeApp}` : 'Standby'})`,
      state: { ...s, input: INPUTS[s.inputIndex] }
    };
  }

  async sendText(device, text) {
    const s = this.#getState(device);
    s.lastText = text;
    s.updatedAt = new Date().toISOString();
    return {
      ok: true,
      protocol: this.id,
      detail: `Texto recibido en pantalla: "${text}"`,
      state: { ...s, input: INPUTS[s.inputIndex] }
    };
  }

  async launchApp(device, appId) {
    const s = this.#getState(device);
    s.power = true;
    s.activeApp = appId;
    s.updatedAt = new Date().toISOString();
    return {
      ok: true,
      protocol: this.id,
      detail: `App iniciada en OmniTV: ${appId}`,
      state: { ...s, input: INPUTS[s.inputIndex] }
    };
  }

  async getStatus(device) {
    const s = this.#getState(device);
    return {
      online: true,
      protocol: this.id,
      paired: true,
      state: { ...s, input: INPUTS[s.inputIndex] }
    };
  }
}
