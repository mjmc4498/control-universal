import dgram from 'node:dgram';

/**
 * Normalizes a MAC address into a 6-byte Buffer.
 */
export function parseMacAddress(mac) {
  if (typeof mac !== 'string') {
    throw new Error('La dirección MAC debe ser texto.');
  }
  const clean = mac.replace(/[^0-9a-fA-F]/g, '');
  if (clean.length !== 12) {
    throw new Error(`Dirección MAC inválida: "${mac}". Se esperan 12 dígitos hexadecimales.`);
  }
  return Buffer.from(clean, 'hex');
}

/**
 * Builds a standard 102-byte Wake-on-LAN magic packet (6x 0xFF + 16x MAC).
 */
export function buildMagicPacket(mac) {
  const macBytes = parseMacAddress(mac);
  const packet = Buffer.alloc(6 + 16 * 6);
  packet.fill(0xff, 0, 6);
  for (let i = 0; i < 16; i += 1) {
    macBytes.copy(packet, 6 + i * 6);
  }
  return packet;
}

/**
 * Sends a Wake-on-LAN UDP broadcast packet to wake a sleeping Smart TV.
 */
export function sendWakeOnLan(mac, { address = '255.255.255.255', port = 9 } = {}) {
  const packet = buildMagicPacket(mac);
  return new Promise((resolve, reject) => {
    const socket = dgram.createSocket('udp4');
    socket.once('error', (err) => {
      socket.close();
      reject(err);
    });
    socket.bind(0, () => {
      try {
        socket.setBroadcast(true);
        socket.send(packet, 0, packet.length, port, address, (err) => {
          socket.close();
          if (err) return reject(err);
          resolve({ sent: true, address, port, bytes: packet.length });
        });
      } catch (err) {
        socket.close();
        reject(err);
      }
    });
  });
}
