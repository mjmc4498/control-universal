import crypto from 'node:crypto';
import net from 'node:net';
import tls from 'node:tls';
import { EventEmitter } from 'node:events';

/**
 * Minimal RFC 6455 WebSocket client over node:net / node:tls.
 * Needed because local TVs (Samsung Tizen, LG webOS) often use self-signed TLS
 * certificates on wss://ip:port without public CA chains.
 */
export class LocalWebSocket extends EventEmitter {
  constructor(urlString, { rejectUnauthorized = false, timeoutMs = 6000, headers = {} } = {}) {
    super();
    this.url = new URL(urlString);
    this.rejectUnauthorized = rejectUnauthorized;
    this.timeoutMs = timeoutMs;
    this.extraHeaders = headers;
    this.socket = null;
    this.buffer = Buffer.alloc(0);
    this.readyState = 0; // 0=CONNECTING, 1=OPEN, 2=CLOSING, 3=CLOSED
  }

  connect() {
    return new Promise((resolve, reject) => {
      const isTls = this.url.protocol === 'wss:';
      const port = Number(this.url.port) || (isTls ? 443 : 80);
      const host = this.url.hostname;
      const path = `${this.url.pathname || '/'}${this.url.search || ''}`;
      const key = crypto.randomBytes(16).toString('base64');
      let settled = false;

      const fail = (err) => {
        if (!settled) {
          settled = true;
          reject(err);
        }
        this.close();
      };

      const onConnect = () => {
        const headerLines = [
          `GET ${path} HTTP/1.1`,
          `Host: ${host}:${port}`,
          'Upgrade: websocket',
          'Connection: Upgrade',
          `Sec-WebSocket-Key: ${key}`,
          'Sec-WebSocket-Version: 13',
          ...Object.entries(this.extraHeaders).map(([k, v]) => `${k}: ${v}`),
          '',
          ''
        ];
        this.socket.write(headerLines.join('\r\n'));
      };

      const socket = isTls
        ? tls.connect({ host, port, rejectUnauthorized: this.rejectUnauthorized, servername: net.isIP(host) ? undefined : host }, onConnect)
        : net.connect({ host, port }, onConnect);

      this.socket = socket;
      socket.setTimeout(this.timeoutMs);

      socket.on('timeout', () => fail(new Error(`Timeout conectando a ${this.url.href}`)));
      socket.on('error', (err) => fail(err));

      let handshakeDone = false;

      socket.on('data', (chunk) => {
        this.buffer = Buffer.concat([this.buffer, chunk]);

        if (!handshakeDone) {
          const headerEnd = this.buffer.indexOf('\r\n\r\n');
          if (headerEnd === -1) return;

          const rawHeaders = this.buffer.subarray(0, headerEnd).toString('utf8');
          this.buffer = this.buffer.subarray(headerEnd + 4);
          const statusLine = rawHeaders.split('\r\n')[0] || '';
          if (!statusLine.includes('101')) {
            return fail(new Error(`Handshake WebSocket rechazado: ${statusLine}`));
          }

          handshakeDone = true;
          this.readyState = 1;
          socket.setTimeout(0);
          if (!settled) {
            settled = true;
            resolve(this);
          }
          this.emit('open');
        }

        if (handshakeDone && this.buffer.length > 0) {
          this.#drainFrames();
        }
      });

      socket.on('close', () => {
        this.readyState = 3;
        this.emit('close');
        if (!settled) {
          settled = true;
          reject(new Error(`Conexión cerrada antes de completar handshake (${this.url.href})`));
        }
      });
    });
  }

  #drainFrames() {
    while (this.buffer.length >= 2) {
      const first = this.buffer[0];
      const second = this.buffer[1];
      const opcode = first & 0x0f;
      const masked = (second & 0x80) !== 0;
      let length = second & 0x7f;
      let offset = 2;

      if (length === 126) {
        if (this.buffer.length < 4) return;
        length = this.buffer.readUInt16BE(2);
        offset = 4;
      } else if (length === 127) {
        if (this.buffer.length < 10) return;
        const bigLen = this.buffer.readBigUInt64BE(2);
        length = Number(bigLen);
        offset = 10;
      }

      const maskBytes = masked ? 4 : 0;
      if (this.buffer.length < offset + maskBytes + length) return;

      let payload = this.buffer.subarray(offset + maskBytes, offset + maskBytes + length);
      if (masked) {
        const mask = this.buffer.subarray(offset, offset + 4);
        const unmasked = Buffer.allocUnsafe(length);
        for (let i = 0; i < length; i += 1) {
          unmasked[i] = payload[i] ^ mask[i % 4];
        }
        payload = unmasked;
      }

      this.buffer = this.buffer.subarray(offset + maskBytes + length);

      if (opcode === 0x8) {
        this.close();
        return;
      }
      if (opcode === 0x9) {
        this.#sendFrame(0x0a, payload);
        continue;
      }
      if (opcode === 0x1 || opcode === 0x0) {
        this.emit('message', payload.toString('utf8'));
      }
    }
  }

  send(data) {
    if (this.readyState !== 1 || !this.socket) {
      throw new Error('WebSocket no está abierto.');
    }
    const payload = Buffer.isBuffer(data) ? data : Buffer.from(String(data), 'utf8');
    this.#sendFrame(0x1, payload);
  }

  #sendFrame(opcode, payload) {
    const len = payload.length;
    const mask = crypto.randomBytes(4);
    let header;
    if (len < 126) {
      header = Buffer.alloc(2);
      header[0] = 0x80 | opcode;
      header[1] = 0x80 | len;
    } else if (len < 65536) {
      header = Buffer.alloc(4);
      header[0] = 0x80 | opcode;
      header[1] = 0x80 | 126;
      header.writeUInt16BE(len, 2);
    } else {
      header = Buffer.alloc(10);
      header[0] = 0x80 | opcode;
      header[1] = 0x80 | 127;
      header.writeBigUInt64BE(BigInt(len), 2);
    }

    const maskedPayload = Buffer.allocUnsafe(len);
    for (let i = 0; i < len; i += 1) {
      maskedPayload[i] = payload[i] ^ mask[i % 4];
    }

    this.socket.write(Buffer.concat([header, mask, maskedPayload]));
  }

  close() {
    if (this.readyState === 3) return;
    this.readyState = 2;
    try {
      if (this.socket && !this.socket.destroyed) {
        this.#sendFrame(0x8, Buffer.alloc(0));
        this.socket.end();
      }
    } catch {
      // Ignore write-after-close errors
    } finally {
      this.readyState = 3;
    }
  }
}
