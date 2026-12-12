# Control Universal

Aplicación web adaptable (PWA móvil y escritorio) + puente multiprotocolo Node.js para controlar televisores Smart por Wi-Fi/LAN y televisores clásicos/sin red mediante emisores infrarrojos (IR) y HDMI-CEC.

## Modos de ejecución

### 1. En tu red Wi-Fi local (control directo de tus TVs)
```bash
npm start
```
Abre `http://localhost:3840` en tu navegador o entra desde la IP Wi-Fi mostrada en consola desde tu celular/tablet.

### 2. En Vercel (App Web / Móvil PWA en la nube)
El proyecto incluye `vercel.json` y `api/index.js` para desplegar el frontend PWA y las rutas `/api/*` en Vercel Serverless.
- En modo nube funciona el Simulador OmniTV, catálogo de 36 marcas, generador/inspector de códigos IR (Pronto / Broadlink / NEC / RC5 / Sony SIRC) y puentes IR/Webhook alcanzables por internet.
- Para controlar TVs dentro de tu Wi-Fi privado (`192.168.x.x`) desde la web en Vercel, inicia `npm start` en un equipo de tu red y enlaza su túnel HTTPS en **Marcas y Puentes IR -> Servidor / Puente de Red Local**.

## Pruebas
```bash
npm test
```
