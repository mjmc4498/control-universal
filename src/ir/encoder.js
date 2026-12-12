/**
 * Universal IR Protocol Encoder & Brand Codeset Database.
 * Encodes standard TV commands into Raw microsecond timings, Pronto Hex, and Broadlink RM packets.
 */

export const IR_PROFILES = {
  samsung: {
    protocol: 'SAMSUNG32',
    carrierHz: 38000,
    codes: {
      POWER: 0xe0e040bf,
      POWER_ON: 0xe0e09966,
      POWER_OFF: 0xe0e019e6,
      VOL_UP: 0xe0e0e01f,
      VOL_DOWN: 0xe0e0d02f,
      MUTE: 0xe0e0f00f,
      CH_UP: 0xe0e048b7,
      CH_DOWN: 0xe0e008f7,
      UP: 0xe0e006f9,
      DOWN: 0xe0e08679,
      LEFT: 0xe0e0a659,
      RIGHT: 0xe0e046b9,
      OK: 0xe0e016e9,
      BACK: 0xe0e01ae5,
      HOME: 0xe0e09e61,
      MENU: 0xe0e058a7,
      SOURCE: 0xe0e0807f,
      INFO: 0xe0e0f807,
      PLAY: 0xe0e0e21d,
      PAUSE: 0xe0e052ad,
      STOP: 0xe0e0629d,
      REWIND: 0xe0e0a25d,
      FAST_FORWARD: 0xe0e012ed,
      NUM_0: 0xe0e08877,
      NUM_1: 0xe0e020df,
      NUM_2: 0xe0e0a05f,
      NUM_3: 0xe0e0609f,
      NUM_4: 0xe0e010ef,
      NUM_5: 0xe0e0906f,
      NUM_6: 0xe0e050af,
      NUM_7: 0xe0e030cf,
      NUM_8: 0xe0e0b04f,
      NUM_9: 0xe0e0708f
    }
  },
  lg: {
    protocol: 'NEC',
    carrierHz: 38000,
    codes: {
      POWER: 0x20df10ef,
      POWER_ON: 0x20df23dc,
      POWER_OFF: 0x20dfa35c,
      VOL_UP: 0x20df40bf,
      VOL_DOWN: 0x20dfc03f,
      MUTE: 0x20df906f,
      CH_UP: 0x20df00ff,
      CH_DOWN: 0x20df807f,
      UP: 0x20df02fd,
      DOWN: 0x20df827d,
      LEFT: 0x20dfe01f,
      RIGHT: 0x20df609f,
      OK: 0x20df22dd,
      BACK: 0x20df14eb,
      HOME: 0x20df3ec1,
      MENU: 0x20dfc23d,
      SOURCE: 0x20dfd02f,
      INFO: 0x20df55aa,
      PLAY: 0x20df0df2,
      PAUSE: 0x20df5da2,
      STOP: 0x20df8d72,
      NUM_0: 0x20df08f7,
      NUM_1: 0x20df8877,
      NUM_2: 0x20df48b7,
      NUM_3: 0x20dfc837,
      NUM_4: 0x20df28d7,
      NUM_5: 0x20dfa857,
      NUM_6: 0x20df6897,
      NUM_7: 0x20dfe817,
      NUM_8: 0x20df18e7,
      NUM_9: 0x20df9867
    }
  },
  sony: {
    protocol: 'SONY_SIRC12',
    carrierHz: 40000,
    codes: {
      POWER: 0xa90,
      POWER_ON: 0x750,
      POWER_OFF: 0xf50,
      VOL_UP: 0x490,
      VOL_DOWN: 0xc90,
      MUTE: 0x290,
      CH_UP: 0x090,
      CH_DOWN: 0x890,
      UP: 0x2f0,
      DOWN: 0xaf0,
      LEFT: 0x2d0,
      RIGHT: 0xcd0,
      OK: 0xa70,
      BACK: 0x62e9,
      HOME: 0x070,
      MENU: 0x070,
      SOURCE: 0xa50,
      INFO: 0x5d0,
      NUM_0: 0x910,
      NUM_1: 0x010,
      NUM_2: 0x810,
      NUM_3: 0x410,
      NUM_4: 0xc10,
      NUM_5: 0x210,
      NUM_6: 0xa10,
      NUM_7: 0x610,
      NUM_8: 0xe10,
      NUM_9: 0x110
    }
  },
  philips_rc5: {
    protocol: 'RC5',
    carrierHz: 36000,
    codes: {
      POWER: 0x0c,
      VOL_UP: 0x10,
      VOL_DOWN: 0x11,
      MUTE: 0x0d,
      CH_UP: 0x20,
      CH_DOWN: 0x21,
      UP: 0x50,
      DOWN: 0x51,
      LEFT: 0x55,
      RIGHT: 0x56,
      OK: 0x57,
      BACK: 0x0a,
      HOME: 0x54,
      MENU: 0x52,
      SOURCE: 0x38,
      NUM_0: 0x00,
      NUM_1: 0x01,
      NUM_2: 0x02,
      NUM_3: 0x03,
      NUM_4: 0x04,
      NUM_5: 0x05,
      NUM_6: 0x06,
      NUM_7: 0x07,
      NUM_8: 0x08,
      NUM_9: 0x09
    }
  },
  tcl: {
    protocol: 'NEC',
    carrierHz: 38000,
    codes: {
      POWER: 0x57e3e817,
      VOL_UP: 0x57e3f00f,
      VOL_DOWN: 0x57e308f7,
      MUTE: 0x57e304fb,
      CH_UP: 0x57e3807f,
      CH_DOWN: 0x57e340bf,
      UP: 0x57e39867,
      DOWN: 0x57e3cc33,
      LEFT: 0x57e37887,
      RIGHT: 0x57e3b44b,
      OK: 0x57e354ab,
      BACK: 0x57e36699,
      HOME: 0x57e3c03f,
      SOURCE: 0x57e3b04f
    }
  },
  hisense: {
    protocol: 'NEC',
    carrierHz: 38000,
    codes: {
      POWER: 0x00fdb04f,
      VOL_UP: 0x00fd22dd,
      VOL_DOWN: 0x00fdc23d,
      MUTE: 0x00fd708f,
      CH_UP: 0x00fd52ad,
      CH_DOWN: 0x00fdd22d,
      UP: 0x00fd906f,
      DOWN: 0x00fd10ef,
      LEFT: 0x00fd50af,
      RIGHT: 0x00fd30cf,
      OK: 0x00fdb04f,
      BACK: 0x00fd6897,
      HOME: 0x00fd7887,
      SOURCE: 0x00fd42bd
    }
  },
  nec_generic: {
    protocol: 'NEC',
    carrierHz: 38000,
    codes: {
      POWER: 0x00ff48b7,
      VOL_UP: 0x00ff906f,
      VOL_DOWN: 0x00ffe01f,
      MUTE: 0x00ffa857,
      CH_UP: 0x00ff629d,
      CH_DOWN: 0x00ff22dd,
      UP: 0x00ff02fd,
      DOWN: 0x00ff9867,
      LEFT: 0x00ffe21d,
      RIGHT: 0x00ffc23d,
      OK: 0x00ff38c7,
      BACK: 0x00ffb04f,
      HOME: 0x00ff18e7,
      MENU: 0x00ff6897,
      SOURCE: 0x00ff30cf
    }
  }
};

// Map additional brands onto compatible IR codesets
const PROFILE_ALIASES = {
  roku: 'tcl',
  vizio: 'lg',
  panasonic: 'nec_generic',
  sharp: 'nec_generic',
  toshiba: 'nec_generic',
  xiaomi: 'nec_generic',
  skyworth: 'nec_generic',
  rca: 'tcl',
  insignia: 'nec_generic',
  westinghouse: 'nec_generic',
  sanyo: 'nec_generic',
  hitachi: 'nec_generic',
  jvc: 'nec_generic',
  magnavox: 'philips_rc5',
  element: 'nec_generic',
  emerson: 'nec_generic',
  onn: 'tcl',
  polaroid: 'nec_generic',
  haier: 'nec_generic',
  kalley: 'nec_generic',
  challenger: 'nec_generic',
  noblex: 'hisense',
  bgh: 'hisense',
  admiral: 'nec_generic',
  grundig: 'philips_rc5',
  daewoo: 'nec_generic',
  loewe: 'philips_rc5',
  telefunken: 'nec_generic'
};

export function resolveIrProfile(profileName = 'nec_generic') {
  const key = String(profileName).toLowerCase();
  const resolvedKey = IR_PROFILES[key] ? key : (PROFILE_ALIASES[key] || 'nec_generic');
  return { name: resolvedKey, ...IR_PROFILES[resolvedKey] };
}

/**
 * Encodes a 32-bit NEC/Samsung frame into microsecond mark/space pairs.
 */
export function encodeNecFamily(code, { headerMark = 9000, headerSpace = 4500 } = {}) {
  const timings = [headerMark, headerSpace];
  for (let bit = 31; bit >= 0; bit -= 1) {
    const isOne = ((code >>> bit) & 1) === 1;
    timings.push(562, isOne ? 1687 : 562);
  }
  timings.push(562);
  return timings;
}

export function encodeSonySirc12(code) {
  const timings = [2400, 600];
  for (let bit = 0; bit < 12; bit += 1) {
    const isOne = ((code >>> bit) & 1) === 1;
    timings.push(isOne ? 1200 : 600, 600);
  }
  return timings;
}

export function encodeRc5(code) {
  const timings = [];
  const fullCode = 0x3000 | (code & 0x3f); // 2 start bits + toggle=0 + 5-bit addr=0 + 6-bit cmd
  for (let bit = 13; bit >= 0; bit -= 1) {
    const isOne = ((fullCode >>> bit) & 1) === 1;
    // RC5 Manchester encoding: 1 = space+mark, 0 = mark+space (889us half-bit)
    timings.push(isOne ? -889 : 889, isOne ? 889 : -889);
  }
  // Merge adjacent same-sign pulses into alternating positive durations
  const merged = [];
  for (const t of timings) {
    if (merged.length === 0) {
      merged.push(Math.abs(t));
    } else if ((t > 0 && merged.length % 2 === 1) || (t < 0 && merged.length % 2 === 0)) {
      merged[merged.length - 1] += Math.abs(t);
    } else {
      merged.push(Math.abs(t));
    }
  }
  return merged;
}

/**
 * Converts microsecond pulse timings into Pronto Hex format.
 */
export function toProntoHex(timings, carrierHz = 38000) {
  const freqDivider = Math.round(1000000 / (carrierHz * 0.241246));
  const pairs = [];
  for (let i = 0; i < timings.length; i += 2) {
    const on = Math.max(1, Math.round((timings[i] * carrierHz) / 1000000));
    const offVal = timings[i + 1] ?? 20000;
    const off = Math.max(1, Math.round((offVal * carrierHz) / 1000000));
    pairs.push(on, off);
  }
  const words = [0x0000, freqDivider, pairs.length / 2, 0x0000, ...pairs];
  return words.map((w) => w.toString(16).toUpperCase().padStart(4, '0')).join(' ');
}

/**
 * Encodes microsecond timings into Broadlink RM payload format (0x26 IR header).
 */
export function toBroadlinkPacket(timings) {
  const encoded = [];
  for (const us of timings) {
    const ticks = Math.max(1, Math.round((us * 269) / 8192));
    if (ticks > 255) {
      encoded.push(0x00, (ticks >> 8) & 0xff, ticks & 0xff);
    } else {
      encoded.push(ticks);
    }
  }
  const len = encoded.length;
  const header = [0x26, 0x00, len & 0xff, (len >> 8) & 0xff];
  const packet = Buffer.from([...header, ...encoded, 0x0d, 0x05]);
  return packet.toString('hex');
}

export function encodeIrCommand(profileName, command) {
  const profile = resolveIrProfile(profileName);
  const code = profile.codes[command] ?? IR_PROFILES.nec_generic.codes[command];
  if (code === undefined) {
    return null;
  }

  let timings;
  if (profile.protocol === 'SAMSUNG32') {
    timings = encodeNecFamily(code, { headerMark: 4500, headerSpace: 4500 });
  } else if (profile.protocol === 'SONY_SIRC12') {
    timings = encodeSonySirc12(code);
  } else if (profile.protocol === 'RC5') {
    timings = encodeRc5(code);
  } else {
    timings = encodeNecFamily(code);
  }

  return {
    profile: profile.name,
    protocol: profile.protocol,
    carrierHz: profile.carrierHz,
    codeHex: `0x${code.toString(16).toUpperCase()}`,
    rawTimings: timings,
    prontoHex: toProntoHex(timings, profile.carrierHz),
    broadlinkHex: toBroadlinkPacket(timings)
  };
}
