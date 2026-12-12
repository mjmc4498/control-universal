// Conditional Polyfill for Popover API when missing
if (!Object.hasOwn(HTMLElement.prototype, 'popover')) {
  import('https://unpkg.com/@oddbird/popover-polyfill@latest/dist/popover.min.js').catch(() => {});
}

const BRIDGE_STORAGE_KEY = 'control_universal_bridge_url';

const state = {
  devices: [],
  discovered: [],
  activeDeviceId: null,
  irHubs: [],
  macros: [],
  brands: [],
  irProfiles: [],
  lanAddresses: [],
  pairingDeviceId: null,
  sseConnected: false,
  runtime: 'local-bridge',
  sessionBridgeBase: null
};

const el = {
  deviceList: document.getElementById('deviceList'),
  lanAccessBox: document.getElementById('lanAccessBox'),
  macroList: document.getElementById('macroList'),
  telemetryLog: document.getElementById('telemetryLog'),
  activeTvLabel: document.getElementById('activeTvLabel'),
  statusDot: document.getElementById('statusDot'),
  oledBrand: document.getElementById('oledBrand'),
  oledProto: document.getElementById('oledProto'),
  oledStatus: document.getElementById('oledStatus'),
  oledMeta: document.getElementById('oledMeta'),
  remoteActionBanner: document.getElementById('remoteActionBanner'),
  fallbackIrCheckbox: document.getElementById('fallbackIrCheckbox'),
  textInputForm: document.getElementById('textInputForm'),
  tvTextInput: document.getElementById('tvTextInput'),
  addTvDialog: document.getElementById('addTvDialog'),
  pairDialog: document.getElementById('pairDialog'),
  bridgesDialog: document.getElementById('bridgesDialog'),
  addTvForm: document.getElementById('addTvForm'),
  brandSelect: document.getElementById('brandSelect'),
  protocolSelect: document.getElementById('protocolSelect'),
  portInput: document.getElementById('portInput'),
  hostInput: document.getElementById('hostInput'),
  irProfileSelect: document.getElementById('irProfileSelect'),
  discoveredList: document.getElementById('discoveredList'),
  probeIpInput: document.getElementById('probeIpInput'),
  pairForm: document.getElementById('pairForm'),
  pairInstructions: document.getElementById('pairInstructions'),
  pairPinField: document.getElementById('pairPinField'),
  pairPskField: document.getElementById('pairPskField'),
  irHubList: document.getElementById('irHubList'),
  addHubForm: document.getElementById('addHubForm'),
  irTestProfile: document.getElementById('irTestProfile'),
  irTestCmd: document.getElementById('irTestCmd'),
  irCodePreview: document.getElementById('irCodePreview'),
  brandDirectory: document.getElementById('brandDirectory'),
  brandCount: document.getElementById('brandCount'),
  brandFilterInput: document.getElementById('brandFilterInput'),
  runtimeModeHint: document.getElementById('runtimeModeHint'),
  bridgeUrlForm: document.getElementById('bridgeUrlForm'),
  bridgeUrlInput: document.getElementById('bridgeUrlInput'),
  resetBridgeUrlBtn: document.getElementById('resetBridgeUrlBtn'),
  toastRegion: document.getElementById('toastRegion'),
  srLiveRegion: document.getElementById('srLiveRegion')
};

function getApiBase() {
  if (state.sessionBridgeBase !== null) {
    return state.sessionBridgeBase.replace(/\/+$/, '');
  }
  const custom = localStorage.getItem(BRIDGE_STORAGE_KEY) || '';
  return custom.replace(/\/+$/, '');
}

async function detectLocalBridgeIfCloud() {
  if (localStorage.getItem(BRIDGE_STORAGE_KEY)) return null;
  const candidates = ['http://localhost:3840', 'http://127.0.0.1:3840'];
  try {
    return await Promise.any(
      candidates.map(async (origin) => {
        const res = await fetch(`${origin}/api/health`, {
          signal: AbortSignal.timeout(3000)
        });
        if (!res.ok) throw new Error('offline');
        const health = await res.json();
        if (health?.ok && health.runtime === 'local-bridge') return origin;
        throw new Error('not-local-bridge');
      })
    );
  } catch {
    return null;
  }
}

async function api(path, options = {}) {
  const res = await fetch(`${getApiBase()}${path}`, {
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Error HTTP ${res.status}`);
  }
  return data;
}

function showToast(message, level = 'info') {
  const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const toast = document.createElement('div');
  toast.id = id;
  toast.className = `toast-item toast-${level}`;
  toast.setAttribute('popover', 'manual');

  const span = document.createElement('span');
  span.textContent = message;

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'btn btn-ghost btn-sm';
  closeBtn.textContent = '✕';
  closeBtn.setAttribute('aria-label', 'Cerrar notificación');
  closeBtn.setAttribute('popovertarget', id);
  closeBtn.setAttribute('popovertargetaction', 'hide');

  toast.append(span, closeBtn);
  el.toastRegion.appendChild(toast);

  if (typeof toast.showPopover === 'function') {
    try { toast.showPopover(); } catch { /* ignore */ }
  }
  toast.classList.add(':popover-open');

  if (typeof document.ariaNotify === 'function') {
    document.ariaNotify(message);
  } else {
    el.srLiveRegion.textContent = message;
  }

  let timeoutId;
  const dismiss = () => {
    clearTimeout(timeoutId);
    if (typeof toast.hidePopover === 'function') {
      try { toast.hidePopover(); } catch { /* ignore */ }
    }
    toast.remove();
  };

  closeBtn.addEventListener('click', dismiss);
  toast.addEventListener('focusin', () => clearTimeout(timeoutId));
  toast.addEventListener('focusout', () => {
    timeoutId = setTimeout(dismiss, 3500);
  });
  timeoutId = setTimeout(dismiss, 4500);
}

function appendTelemetry(entry) {
  const li = document.createElement('li');
  li.className = `telemetry-item ${entry.level || 'info'}`;
  const time = new Date(entry.timestamp || Date.now()).toLocaleTimeString();
  li.textContent = `[${time}] ${entry.protocol || 'hub'} · ${entry.command || 'EVENT'}: ${entry.detail}`;
  el.telemetryLog.prepend(li);
  while (el.telemetryLog.children.length > 40) {
    el.telemetryLog.lastElementChild.remove();
  }
}

function getActiveDevice() {
  return state.devices.find((d) => d.id === state.activeDeviceId) || state.devices[0] || null;
}

function renderActionBanner(device) {
  el.remoteActionBanner.innerHTML = '';

  if (state.runtime === 'vercel-serverless' && !getApiBase()) {
    el.remoteActionBanner.hidden = false;
    const msg = document.createElement('span');
    msg.textContent = 'Conecta un puente Wi-Fi local (localhost:3840) o un túnel HTTPS para controlar TVs en tu red privada.';
    const retryBtn = document.createElement('button');
    retryBtn.type = 'button';
    retryBtn.className = 'btn btn-primary btn-sm';
    retryBtn.textContent = 'Reintentar Puente';
    retryBtn.addEventListener('click', async () => {
      const found = await detectLocalBridgeIfCloud();
      if (found) {
        state.sessionBridgeBase = found;
        showToast('Puente Wi-Fi local conectado.');
        window.location.reload();
      } else {
        showToast('No se detectó puente en localhost:3840. Asegúrate de tener "npm start" activo o configura tu URL HTTPS.', 'error');
      }
    });
    const cfgBtn = document.createElement('button');
    cfgBtn.type = 'button';
    cfgBtn.className = 'btn btn-secondary btn-sm';
    cfgBtn.textContent = 'Configurar Túnel';
    cfgBtn.addEventListener('click', () => el.bridgesDialog.showModal());
    el.remoteActionBanner.append(msg, retryBtn, cfgBtn);
    return;
  }

  if (!device) {
    el.remoteActionBanner.hidden = false;
    const msg = document.createElement('span');
    msg.textContent = state.discovered.length
      ? `Se detectaron ${state.discovered.length} TV(s) en tu Wi-Fi. Agrégalo en "Mis TVs".`
      : 'Agrega o escanea tu televisor real en tu red Wi-Fi o por Infrarrojo.';
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn btn-primary btn-sm';
    btn.textContent = 'Buscar / Agregar TV';
    btn.addEventListener('click', () => {
      el.addTvDialog.showModal();
      runDiscovery(el.probeIpInput.value.trim());
    });
    el.remoteActionBanner.append(msg, btn);
    return;
  }

  if (!device.paired) {
    el.remoteActionBanner.hidden = false;
    const msg = document.createElement('span');
    msg.textContent = `Empareja "${device.name}" para autorizar el control.`;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn btn-primary btn-sm';
    btn.textContent = 'Emparejar ahora';
    btn.addEventListener('click', () => openPairDialog(device));
    el.remoteActionBanner.append(msg, btn);
    return;
  }

  el.remoteActionBanner.hidden = true;
}

function updateOledFromDevice(device, detailText = null) {
  renderActionBanner(device);

  if (!device) {
    el.activeTvLabel.textContent = state.runtime === 'vercel-serverless' && !getApiBase()
      ? 'Sin puente local'
      : 'Sin TV seleccionado';
    el.oledBrand.textContent = 'Control Universal';
    el.oledProto.textContent = state.runtime === 'vercel-serverless' && !getApiBase() ? 'NUBE' : 'WI-FI / IR';
    el.oledStatus.textContent = state.discovered.length
      ? `${state.discovered.length} TV detectado(s) en tu Wi-Fi — selecciona uno`
      : 'Agrega o escanea un televisor real para comenzar';
    el.statusDot.classList.add('offline');
    return;
  }

  el.activeTvLabel.textContent = device.name;
  el.oledBrand.textContent = `${device.brand} · ${device.room || 'General'}`;
  el.oledProto.textContent = device.protocol.toUpperCase();
  el.statusDot.classList.toggle('offline', !device.paired);
  if (detailText) {
    el.oledStatus.textContent = detailText;
  } else {
    el.oledStatus.textContent = device.host ? `Listo · ${device.host}:${device.port || 'auto'}` : 'Listo para enviar comandos';
  }
}

function renderDevices() {
  el.deviceList.innerHTML = '';

  if (state.devices.length === 0) {
    const empty = document.createElement('li');
    empty.className = 'device-empty-note';
    empty.textContent = state.discovered.length
      ? 'TVs detectados en tu Wi-Fi listos para agregar:'
      : 'Aún no hay televisores guardados. Pulsa "Escanear Red" o "+ Agregar / Buscar TV".';
    el.deviceList.appendChild(empty);
  }

  for (const dev of state.devices) {
    const li = document.createElement('li');
    li.className = `device-item ${dev.id === state.activeDeviceId ? 'active' : ''}`;

    const top = document.createElement('div');
    top.className = 'device-top';

    const name = document.createElement('span');
    name.className = 'device-name';
    name.textContent = dev.name;

    const badge = document.createElement('span');
    badge.className = 'device-meta';
    badge.textContent = dev.paired ? 'Emparejado' : 'Requiere enlace';

    top.append(name, badge);

    const meta = document.createElement('div');
    meta.className = 'device-meta';
    meta.textContent = `${dev.brand} · ${dev.protocol}${dev.host ? ` (${dev.host})` : ''}`;

    const actions = document.createElement('div');
    actions.className = 'device-actions';

    const useBtn = document.createElement('button');
    useBtn.type = 'button';
    useBtn.className = `btn btn-sm ${dev.id === state.activeDeviceId ? 'btn-primary' : 'btn-secondary'}`;
    useBtn.textContent = dev.id === state.activeDeviceId ? 'Activo' : 'Controlar';
    useBtn.addEventListener('click', async () => {
      await api(`/api/devices/${encodeURIComponent(dev.id)}/activate`, { method: 'POST' });
      state.activeDeviceId = dev.id;
      renderDevices();
      updateOledFromDevice(dev);
    });

    const pairBtn = document.createElement('button');
    pairBtn.type = 'button';
    pairBtn.className = 'btn btn-ghost btn-sm';
    pairBtn.textContent = 'Emparejar';
    pairBtn.addEventListener('click', () => openPairDialog(dev));

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'btn btn-ghost btn-sm';
    delBtn.textContent = 'Quitar';
    delBtn.addEventListener('click', async () => {
      const res = await api(`/api/devices/${encodeURIComponent(dev.id)}`, { method: 'DELETE' });
      state.devices = state.devices.filter((d) => d.id !== dev.id);
      state.activeDeviceId = res.activeDeviceId;
      renderDevices();
      updateOledFromDevice(getActiveDevice());
      showToast(`Televisor "${dev.name}" eliminado.`);
    });

    actions.append(useBtn, pairBtn, delBtn);
    li.append(top, meta, actions);
    el.deviceList.appendChild(li);
  }

  // Show newly discovered LAN TVs that aren't saved yet
  const savedHosts = new Set(state.devices.map((d) => `${d.host}|${d.protocol}`));
  for (const found of state.discovered) {
    if (savedHosts.has(`${found.host}|${found.protocol}`)) continue;
    const li = document.createElement('li');
    li.className = 'device-item';
    li.innerHTML = `
      <div class="device-top">
        <span class="device-name">${found.name}</span>
        <span class="device-meta">Detectado</span>
      </div>
      <div class="device-meta">${found.brand} · ${found.protocol} (${found.host}:${found.port || 'auto'})</div>
    `;
    const addBtn = document.createElement('button');
    addBtn.type = 'button';
    addBtn.className = 'btn btn-primary btn-sm';
    addBtn.textContent = 'Conectar y Controlar';
    addBtn.addEventListener('click', async () => {
      const saved = await api('/api/devices', { method: 'POST', body: JSON.stringify(found) });
      await api(`/api/devices/${encodeURIComponent(saved.device.id)}/activate`, { method: 'POST' });
      await refreshDevices();
      showToast(`"${saved.device.name}" agregado. Pulsa Emparejar si tu TV pide permiso.`);
    });
    const actions = document.createElement('div');
    actions.className = 'device-actions';
    actions.appendChild(addBtn);
    li.appendChild(actions);
    el.deviceList.appendChild(li);
  }

  updateOledFromDevice(getActiveDevice());
}

function renderMacros() {
  el.macroList.innerHTML = '';
  for (const macro of state.macros) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn macro-btn';
    btn.innerHTML = `<span>${macro.name}</span><span class="device-meta">${macro.steps.length} pasos ▶</span>`;
    btn.addEventListener('click', async () => {
      try {
        const dev = getActiveDevice();
        if (!dev) return;
        const res = await api(`/api/macros/${encodeURIComponent(macro.id)}/run`, {
          method: 'POST',
          body: JSON.stringify({ deviceId: dev.id })
        });
        showToast(`Escena "${macro.name}" ejecutada (${res.results.length} pasos).`);
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
    el.macroList.appendChild(btn);
  }
}

function renderLanAccess() {
  if (state.runtime === 'vercel-serverless' && !getApiBase()) {
    el.lanAccessBox.innerHTML = 'Modo Nube (Vercel): para controlar TVs de tu Wi-Fi en casa, inicia el puente local (<code>npm start</code>) en este equipo o ingresa la URL HTTPS en <strong>Marcas y Puentes IR</strong>.';
    return;
  }
  if (!state.lanAddresses.length) {
    el.lanAccessBox.textContent = `Puente conectado: ${getApiBase() || window.location.origin}`;
    return;
  }
  const port = '3840';
  const urls = state.lanAddresses.map((a) => `<code>http://${a.address}:${port}</code>`).join(' ');
  el.lanAccessBox.innerHTML = `Controla desde tu móvil en el mismo Wi-Fi: ${urls}`;
}

function renderBrandsAndIr() {
  el.brandSelect.innerHTML = '';
  for (const b of state.brands) {
    const opt = document.createElement('option');
    opt.value = b.brand;
    opt.textContent = b.brand;
    el.brandSelect.appendChild(opt);
  }

  el.irProfileSelect.innerHTML = '';
  el.irTestProfile.innerHTML = '';
  for (const b of state.brands) {
    const opt1 = document.createElement('option');
    opt1.value = b.irProfile;
    opt1.textContent = `${b.brand} (${b.irProfile})`;
    el.irProfileSelect.appendChild(opt1);
  }
  for (const prof of state.irProfiles) {
    const opt2 = document.createElement('option');
    opt2.value = prof;
    opt2.textContent = prof.toUpperCase();
    el.irTestProfile.appendChild(opt2);
  }

  el.brandCount.textContent = String(state.brands.length);
  renderBrandDirectory();
}

function renderBrandDirectory(filter = '') {
  const q = filter.trim().toLowerCase();
  el.brandDirectory.innerHTML = '';
  const list = state.brands.filter((b) => !q || b.brand.toLowerCase().includes(q) || b.notes.toLowerCase().includes(q));
  for (const b of list) {
    const card = document.createElement('div');
    card.className = 'brand-card';
    card.innerHTML = `
      <strong>${b.brand}</strong>
      <span>Wi-Fi: ${b.smartProtocols.join(', ')}</span>
      <span>IR: ${b.irProfile} · CEC: Sí</span>
    `;
    card.title = b.notes;
    el.brandDirectory.appendChild(card);
  }
}

function renderIrHubs() {
  el.irHubList.innerHTML = '';
  if (state.irHubs.length === 0) {
    const li = document.createElement('li');
    li.className = 'hint-text';
    li.textContent = 'No hay emisores IR físicos configurados todavía. Sin emisor, Control Universal muestra los códigos Pronto/Broadlink generados.';
    el.irHubList.appendChild(li);
    return;
  }

  for (const hub of state.irHubs) {
    const li = document.createElement('li');
    li.className = 'hub-item';
    li.innerHTML = `<span><strong>${hub.name}</strong> (${hub.driver} · ${hub.host}:${hub.port})</span>`;
    const rm = document.createElement('button');
    rm.type = 'button';
    rm.className = 'btn btn-ghost btn-sm';
    rm.textContent = 'Eliminar';
    rm.addEventListener('click', async () => {
      const res = await api(`/api/ir-hubs/${encodeURIComponent(hub.id)}`, { method: 'DELETE' });
      state.irHubs = res.irHubs;
      renderIrHubs();
      showToast(`Emisor IR "${hub.name}" eliminado.`);
    });
    li.appendChild(rm);
    el.irHubList.appendChild(li);
  }
}

async function sendRemoteCommand(command) {
  const device = getActiveDevice();
  if (!device) {
    showToast('Agrega o selecciona un televisor primero.', 'error');
    return;
  }

  try {
    const res = await api(`/api/devices/${encodeURIComponent(device.id)}/command`, {
      method: 'POST',
      body: JSON.stringify({
        command,
        fallbackIr: el.fallbackIrCheckbox.checked
      })
    });
    if (res.state) {
      updateOledFromDevice(device, `${res.state.power ? 'ENCENDIDO' : 'APAGADO'} · Vol ${res.state.volume}% · CH ${res.state.channel} · ${res.state.activeApp}`);
    } else {
      updateOledFromDevice(device, res.detail || `Enviado: ${command}`);
    }
    if (!state.sseConnected) {
      appendTelemetry({ level: 'ok', protocol: res.protocol || device.protocol, command, detail: res.detail || command });
    }
  } catch (err) {
    el.oledStatus.textContent = `Error: ${err.message}`;
    if (!state.sseConnected) {
      appendTelemetry({ level: 'error', protocol: device.protocol, command, detail: err.message });
    }
    showToast(err.message, 'error');
  }
}

async function runDiscovery(targetIp = '') {
  el.discoveredList.innerHTML = '<p class="hint-text">Escaneando red local (SSDP, mDNS, puertos Smart TV, ARP, Hubs IR y dispositivos cercanos)...</p>';
  try {
    const res = await api('/api/discover', {
      method: 'POST',
      body: JSON.stringify({ targetIp })
    });
    state.lanAddresses = res.localInterfaces || state.lanAddresses;
    renderLanAccess();

    if (res.serverlessNotice) {
      el.discoveredList.innerHTML = `<p class="hint-text">${res.serverlessNotice}</p>`;
      return;
    }

    const tvs = res.discovered || [];
    const hubs = res.irHubs || [];
    const lanDevices = res.networkDevices || [];
    const btDevices = res.nearbyBluetooth || [];

    if (tvs.length > 0) {
      state.discovered = tvs;
      renderDevices();
    }

    if (!tvs.length && !hubs.length && !lanDevices.length && !btDevices.length) {
      el.discoveredList.innerHTML = '<p class="hint-text">No se detectaron dispositivos en la red ni cercanos. Si conoces la IP de tu TV escríbela arriba o agrégalo manualmente.</p>';
      return;
    }

    el.discoveredList.innerHTML = '';

    if (tvs.length) {
      const title = document.createElement('h3');
      title.className = 'discovered-group-title';
      title.textContent = `Televisores y Reproductores (${tvs.length})`;
      el.discoveredList.appendChild(title);

      for (const item of tvs) {
        const card = document.createElement('div');
        card.className = 'discovered-card';
        card.innerHTML = `
          <div>
            <strong>${item.name}</strong>
            <div class="device-meta">${item.brand} · ${item.protocol} · ${item.host}:${item.port || 'auto'}${item.mac ? ` · MAC ${item.mac}` : ''} (${item.source})</div>
          </div>
        `;
        const addBtn = document.createElement('button');
        addBtn.type = 'button';
        addBtn.className = 'btn btn-primary btn-sm';
        addBtn.textContent = 'Agregar';
        addBtn.addEventListener('click', async () => {
          const saved = await api('/api/devices', {
            method: 'POST',
            body: JSON.stringify(item)
          });
          await refreshDevices();
          state.activeDeviceId = saved.device.id;
          await api(`/api/devices/${encodeURIComponent(saved.device.id)}/activate`, { method: 'POST' });
          renderDevices();
          el.addTvDialog.close();
          showToast(`Televisor "${saved.device.name}" agregado.`);
        });
        card.appendChild(addBtn);
        el.discoveredList.appendChild(card);
      }
    }

    if (hubs.length) {
      const title = document.createElement('h3');
      title.className = 'discovered-group-title';
      title.textContent = `Emisores Infrarrojos en Red (${hubs.length})`;
      el.discoveredList.appendChild(title);

      for (const hub of hubs) {
        const card = document.createElement('div');
        card.className = 'discovered-card';
        card.innerHTML = `
          <div>
            <strong>${hub.name}</strong>
            <div class="device-meta">${hub.driver} · ${hub.host}:${hub.port} (${hub.source})</div>
          </div>
        `;
        const addHubBtn = document.createElement('button');
        addHubBtn.type = 'button';
        addHubBtn.className = 'btn btn-secondary btn-sm';
        addHubBtn.textContent = 'Agregar Hub IR';
        addHubBtn.addEventListener('click', async () => {
          const saved = await api('/api/ir-hubs', { method: 'POST', body: JSON.stringify(hub) });
          state.irHubs = saved.irHubs;
          renderIrHubs();
          showToast(`Emisor IR "${hub.name}" guardado.`);
        });
        card.appendChild(addHubBtn);
        el.discoveredList.appendChild(card);
      }
    }

    if (lanDevices.length) {
      const title = document.createElement('h3');
      title.className = 'discovered-group-title';
      title.textContent = `Dispositivos en la Red Wi-Fi (${lanDevices.length})`;
      el.discoveredList.appendChild(title);

      for (const dev of lanDevices) {
        const card = document.createElement('div');
        card.className = 'discovered-card';
        card.innerHTML = `
          <div>
            <strong>${dev.name}</strong>
            <div class="device-meta">${dev.host} · MAC ${dev.mac}${dev.isTv ? ' · TV detectada' : ''}</div>
          </div>
        `;
        const probeBtn = document.createElement('button');
        probeBtn.type = 'button';
        probeBtn.className = 'btn btn-ghost btn-sm';
        probeBtn.textContent = 'Probar / Usar IP';
        probeBtn.addEventListener('click', () => {
          el.hostInput.value = dev.host;
          const macInput = el.addTvForm.querySelector('[name="mac"]');
          if (macInput) macInput.value = dev.mac;
          el.probeIpInput.value = dev.host;
          runDiscovery(dev.host);
        });
        card.appendChild(probeBtn);
        el.discoveredList.appendChild(card);
      }
    }

    if (btDevices.length) {
      const title = document.createElement('h3');
      title.className = 'discovered-group-title';
      title.textContent = `Dispositivos Cercanos Bluetooth (${btDevices.length})`;
      el.discoveredList.appendChild(title);

      for (const bt of btDevices.slice(0, 12)) {
        const card = document.createElement('div');
        card.className = 'discovered-card';
        card.innerHTML = `
          <div>
            <strong>${bt.name}</strong>
            <div class="device-meta">${bt.type} · ${bt.address} · ${bt.connected ? 'Conectado cercano' : 'Detectado / Emparejado'}</div>
          </div>
        `;
        el.discoveredList.appendChild(card);
      }
    }
  } catch (err) {
    el.discoveredList.innerHTML = `<p class="hint-text">Error en escaneo: ${err.message}</p>`;
  }
}

function openPairDialog(device) {
  state.pairingDeviceId = device.id;
  el.pairPinField.hidden = device.protocol !== 'vizio-smartcast' && device.protocol !== 'sony-bravia';
  el.pairPskField.hidden = device.protocol !== 'sony-bravia';

  if (device.protocol === 'samsung-tizen') {
    el.pairInstructions.textContent = 'Enciende tu Samsung TV, pulsa "Conectar / Emparejar" y acepta el aviso de "Control Universal" en la pantalla del televisor.';
  } else if (device.protocol === 'lg-webos') {
    el.pairInstructions.textContent = 'Al pulsar "Conectar / Emparejar", tu televisor LG webOS mostrará un aviso para aceptar Control Universal y guardar la clave de enlace.';
  } else if (device.protocol === 'sony-bravia') {
    el.pairInstructions.textContent = 'Puedes usar tu clave PSK configurada en el menú Red del Sony Bravia, o dejar PSK vacío para solicitar un PIN en pantalla.';
  } else if (device.protocol === 'vizio-smartcast') {
    el.pairInstructions.textContent = 'Pulsa primero sin PIN para mostrar el código de 4 dígitos en tu Vizio TV, luego escríbelo arriba.';
  } else {
    el.pairInstructions.textContent = `Pulsa "Conectar / Emparejar" para comprobar y enlazar ${device.name} (${device.protocol}).`;
  }

  el.pairDialog.showModal();
}

function setupDialogLightDismiss(dialog) {
  // Always reset returnValue on close per Modern Web Guidance
  dialog.addEventListener('close', () => {
    dialog.returnValue = '';
  });

  if (!('closedBy' in HTMLDialogElement.prototype)) {
    const outside = (e) => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    let pressedOutside = false;
    dialog.addEventListener('pointerdown', (e) => { pressedOutside = outside(e); });
    dialog.addEventListener('pointerup', (e) => {
      if (pressedOutside && outside(e)) dialog.close();
    });
  }
}

async function refreshDevices() {
  const data = await api('/api/devices');
  state.devices = data.devices;
  state.activeDeviceId = data.activeDeviceId;
  state.irHubs = data.irHubs;
  state.macros = data.macros;
  renderDevices();
  renderMacros();
  renderIrHubs();
}

async function bootstrap() {
  setupDialogLightDismiss(el.addTvDialog);
  setupDialogLightDismiss(el.pairDialog);
  setupDialogLightDismiss(el.bridgesDialog);

  let health = await api('/api/health');
  if (health.runtime === 'vercel-serverless' && !getApiBase()) {
    const localBridge = await detectLocalBridgeIfCloud();
    if (localBridge) {
      state.sessionBridgeBase = localBridge;
      health = await api('/api/health');
      showToast('Conectado automáticamente a tu puente Wi-Fi local (localhost:3840).');
    }
  }

  const brandsData = await api('/api/brands');
  state.lanAddresses = health.lanAddresses || [];
  state.runtime = health.runtime || 'local-bridge';
  state.brands = brandsData.brands || [];
  state.irProfiles = brandsData.irProfiles || [];

  el.bridgeUrlInput.value = getApiBase();
  el.runtimeModeHint.textContent = state.runtime === 'vercel-serverless'
    ? 'Ejecutándose en Vercel (Nube). Inicia "npm start" en tu Mac/PC para que esta web controle tus TVs por Wi-Fi automáticamente, o pega un túnel HTTPS.'
    : `Conectado al puente Wi-Fi real (${getApiBase() || window.location.origin}) con control directo sobre tu red local.`;

  renderLanAccess();
  renderBrandsAndIr();
  await refreshDevices();

  // Auto-discover real TVs on the LAN when running with a local bridge and no TV is saved yet
  if (state.runtime !== 'vercel-serverless' && state.devices.length === 0) {
    api('/api/discover', { method: 'POST', body: JSON.stringify({ timeoutMs: 2200 }) })
      .then((res) => {
        if (Array.isArray(res.discovered) && res.discovered.length > 0) {
          state.discovered = res.discovered;
          renderDevices();
          showToast(`${res.discovered.length} televisor(es) encontrado(s) en tu Wi-Fi.`);
        }
      })
      .catch(() => {});
  } else if (state.runtime === 'vercel-serverless' && !getApiBase()) {
    // Poll client-side for localhost bridge coming online so open Vercel tabs connect automatically
    const bridgeWatcher = setInterval(async () => {
      const found = await detectLocalBridgeIfCloud();
      if (found) {
        clearInterval(bridgeWatcher);
        state.sessionBridgeBase = found;
        window.location.reload();
      }
    }, 5000);
  }

  // Mobile tab navigation
  document.querySelectorAll('[data-mobile-tab]').forEach((tabBtn) => {
    tabBtn.addEventListener('click', () => {
      const target = tabBtn.dataset.mobileTab;
      document.querySelectorAll('[data-mobile-tab]').forEach((b) => b.classList.toggle('is-active', b === tabBtn));
      document.querySelectorAll('.mobile-panel').forEach((panel) => {
        panel.classList.toggle('is-active', panel.dataset.panel === target);
      });
    });
  });

  el.bridgeUrlForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const url = el.bridgeUrlInput.value.trim().replace(/\/+$/, '');
    if (!url) return;
    localStorage.setItem(BRIDGE_STORAGE_KEY, url);
    showToast('Puente remoto guardado. Recargando...');
    window.location.reload();
  });

  el.resetBridgeUrlBtn.addEventListener('click', () => {
    localStorage.removeItem(BRIDGE_STORAGE_KEY);
    el.bridgeUrlInput.value = '';
    showToast('Restablecido al servidor actual. Recargando...');
    window.location.reload();
  });

  // Brand change autofills recommended protocol, port, and IR profile
  el.brandSelect.addEventListener('change', () => {
    const match = state.brands.find((b) => b.brand === el.brandSelect.value);
    if (!match) return;
    el.protocolSelect.value = match.smartProtocols[0] || 'ir-bridge';
    el.portInput.value = match.defaultPort || '';
    el.irProfileSelect.value = match.irProfile || 'nec_generic';
  });

  // Remote buttons
  document.querySelectorAll('[data-cmd]').forEach((btn) => {
    btn.addEventListener('click', () => sendRemoteCommand(btn.dataset.cmd));
  });

  document.getElementById('wolBtn').addEventListener('click', async () => {
    const dev = getActiveDevice();
    if (!dev) return;
    try {
      await api(`/api/devices/${encodeURIComponent(dev.id)}/wol`, { method: 'POST' });
      showToast(`Paquete Wake-on-LAN enviado a ${dev.name}`);
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  el.textInputForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const text = el.tvTextInput.value.trim();
    if (!text) return;
    const dev = getActiveDevice();
    if (!dev) return;
    try {
      const res = await api(`/api/devices/${encodeURIComponent(dev.id)}/text`, {
        method: 'POST',
        body: JSON.stringify({ text })
      });
      el.oledStatus.textContent = res.detail;
      el.tvTextInput.value = '';
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  // Dialog openers & closers
  document.getElementById('openAddTvBtn').addEventListener('click', () => el.addTvDialog.showModal());
  document.getElementById('openBridgesBtn').addEventListener('click', () => el.bridgesDialog.showModal());
  document.querySelectorAll('[data-close-dialog]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const dlg = document.getElementById(btn.dataset.closeDialog);
      if (dlg?.open) dlg.close();
    });
  });

  document.getElementById('scanLanBtn').addEventListener('click', () => {
    el.addTvDialog.showModal();
    runDiscovery(el.probeIpInput.value.trim());
  });
  document.getElementById('modalScanBtn').addEventListener('click', () => {
    runDiscovery(el.probeIpInput.value.trim());
  });
  document.getElementById('bluetoothScanBtn').addEventListener('click', async () => {
    if (!navigator.bluetooth?.requestDevice) {
      showToast('Tu navegador no soporta Web Bluetooth directo; revisa la lista de Dispositivos Cercanos tras pulsar Buscar.', 'error');
      return;
    }
    try {
      const bt = await navigator.bluetooth.requestDevice({ acceptAllDevices: true });
      const card = document.createElement('div');
      card.className = 'discovered-card';
      card.innerHTML = `
        <div>
          <strong>${bt.name || 'Dispositivo BLE cercano'}</strong>
          <div class="device-meta">Web Bluetooth · ID ${bt.id}</div>
        </div>
      `;
      el.discoveredList.prepend(card);
      showToast(`Dispositivo Bluetooth detectado: ${bt.name || bt.id}`);
    } catch (err) {
      if (err.name !== 'NotFoundError') {
        showToast(`Bluetooth: ${err.message}`, 'error');
      }
    }
  });

  el.addTvForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(el.addTvForm);
    const payload = Object.fromEntries(fd.entries());
    try {
      const saved = await api('/api/devices', {
        method: 'POST',
        body: JSON.stringify(payload)
      });
      await refreshDevices();
      state.activeDeviceId = saved.device.id;
      await api(`/api/devices/${encodeURIComponent(saved.device.id)}/activate`, { method: 'POST' });
      renderDevices();
      el.addTvForm.reset();
      el.addTvDialog.close();
      showToast(`Televisor "${saved.device.name}" guardado y activado.`);
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  el.pairForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!state.pairingDeviceId) return;
    const fd = new FormData(el.pairForm);
    const payload = Object.fromEntries(fd.entries());
    try {
      const res = await api(`/api/devices/${encodeURIComponent(state.pairingDeviceId)}/pair`, {
        method: 'POST',
        body: JSON.stringify(payload)
      });
      await refreshDevices();
      showToast(res.message || 'Emparejamiento actualizado.');
      if (res.paired) {
        el.pairDialog.close();
      }
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  el.addHubForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(el.addHubForm);
    const payload = Object.fromEntries(fd.entries());
    try {
      const res = await api('/api/ir-hubs', {
        method: 'POST',
        body: JSON.stringify(payload)
      });
      state.irHubs = res.irHubs;
      renderIrHubs();
      el.addHubForm.reset();
      showToast(`Emisor IR "${res.hub.name}" guardado.`);
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  document.getElementById('inspectIrBtn').addEventListener('click', async () => {
    const profile = el.irTestProfile.value;
    const command = el.irTestCmd.value;
    try {
      const data = await api(`/api/ir/encode?profile=${encodeURIComponent(profile)}&command=${encodeURIComponent(command)}`);
      el.irCodePreview.textContent = JSON.stringify({
        protocolo: data.protocol,
        portadoraHz: data.carrierHz,
        codigoHex: data.codeHex,
        prontoHex: data.prontoHex,
        broadlinkHex: data.broadlinkHex
      }, null, 2);
    } catch (err) {
      el.irCodePreview.textContent = err.message;
    }
  });

  el.brandFilterInput.addEventListener('input', () => {
    renderBrandDirectory(el.brandFilterInput.value);
  });

  document.getElementById('clearLogBtn').addEventListener('click', () => {
    el.telemetryLog.innerHTML = '';
  });

  // Theme toggle (overrides system color-scheme cleanly)
  document.getElementById('themeToggleBtn').addEventListener('click', () => {
    const root = document.documentElement;
    const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    const current = root.dataset.theme || (prefersDark ? 'dark' : 'light');
    const next = current === 'dark' ? 'light' : 'dark';
    root.dataset.theme = next;
  });

  // Keyboard shortcuts when not focused in inputs/dialogs
  document.addEventListener('keydown', (e) => {
    if (document.querySelector('dialog[open]')) return;
    const tag = document.activeElement?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

    const map = {
      ArrowUp: 'UP',
      ArrowDown: 'DOWN',
      ArrowLeft: 'LEFT',
      ArrowRight: 'RIGHT',
      Enter: 'OK',
      Backspace: 'BACK',
      '+': 'VOL_UP',
      '=': 'VOL_UP',
      '-': 'VOL_DOWN',
      m: 'MUTE',
      M: 'MUTE',
      h: 'HOME',
      H: 'HOME'
    };
    const cmd = map[e.key];
    if (cmd && tag !== 'BUTTON') {
      e.preventDefault();
      sendRemoteCommand(cmd);
    }
  });

  // Live SSE telemetry (only in persistent local bridge runtime)
  if (state.runtime !== 'vercel-serverless') {
    const evtSource = new EventSource(`${getApiBase()}/api/events`);
    evtSource.addEventListener('connected', () => {
      state.sseConnected = true;
    });
    evtSource.addEventListener('telemetry', (evt) => {
      try {
        appendTelemetry(JSON.parse(evt.data));
      } catch {
        // ignore
      }
    });
  }
}

bootstrap().catch((err) => {
  showToast(`Error iniciando Control Universal: ${err.message}`, 'error');
});
