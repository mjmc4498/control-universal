import http from 'node:http';
import https from 'node:https';

/**
 * Lightweight HTTP/HTTPS request helper that allows self-signed local TV TLS certs
 * without disabling TLS verification globally.
 */
export function localRequest(urlString, { method = 'GET', headers = {}, body = null, timeoutMs = 5000, rejectUnauthorized = false } = {}) {
  return new Promise((resolve, reject) => {
    const url = new URL(urlString);
    const isHttps = url.protocol === 'https:';
    const transport = isHttps ? https : http;

    const payload = body == null
      ? null
      : typeof body === 'string' || Buffer.isBuffer(body)
        ? body
        : JSON.stringify(body);

    const requestHeaders = { ...headers };
    if (payload != null && !requestHeaders['Content-Length'] && !requestHeaders['content-length']) {
      requestHeaders['Content-Length'] = Buffer.byteLength(payload);
    }

    const req = transport.request(
      {
        protocol: url.protocol,
        hostname: url.hostname,
        port: url.port || (isHttps ? 443 : 80),
        path: `${url.pathname}${url.search}`,
        method,
        headers: requestHeaders,
        timeout: timeoutMs,
        ...(isHttps ? { rejectUnauthorized } : {})
      },
      (res) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          let json = null;
          try {
            json = text ? JSON.parse(text) : null;
          } catch {
            // Non-JSON response (XML, plain text, empty)
          }
          resolve({
            ok: res.statusCode >= 200 && res.statusCode < 300,
            status: res.statusCode ?? 0,
            headers: res.headers,
            text,
            json
          });
        });
      }
    );

    req.on('timeout', () => {
      req.destroy(new Error(`Timeout HTTP (${timeoutMs}ms) hacia ${url.href}`));
    });
    req.on('error', reject);
    if (payload != null) {
      req.write(payload);
    }
    req.end();
  });
}
