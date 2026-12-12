import { sendWakeOnLan } from '../core/wol.js';

/**
 * Base contract for all Control Universal TV adapters.
 */
export class BaseAdapter {
  constructor(id, label) {
    this.id = id;
    this.label = label;
  }

  async pair(_device, _options = {}) {
    return { paired: true, message: `${this.label} no requiere emparejamiento adicional.` };
  }

  async sendCommand(_device, _command) {
    throw new Error(`sendCommand no implementado en ${this.id}`);
  }

  async sendText(_device, _text) {
    throw new Error(`Entrada de texto directa no soportada por ${this.label}`);
  }

  async launchApp(_device, _appId) {
    throw new Error(`Lanzamiento directo de apps no soportado por ${this.label}`);
  }

  async getStatus(device) {
    return {
      online: Boolean(device.host || device.protocol === 'virtual-demo'),
      protocol: this.id,
      paired: Boolean(device.paired)
    };
  }

  async wakeOnLan(device) {
    if (!device.mac) {
      throw new Error('Este televisor no tiene dirección MAC configurada para Wake-on-LAN.');
    }
    return sendWakeOnLan(device.mac);
  }
}
