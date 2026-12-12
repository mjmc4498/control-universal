/**
 * Canonical remote control commands shared across all TV protocol adapters.
 */
export const COMMANDS = Object.freeze({
  POWER: 'POWER',
  POWER_ON: 'POWER_ON',
  POWER_OFF: 'POWER_OFF',
  VOL_UP: 'VOL_UP',
  VOL_DOWN: 'VOL_DOWN',
  MUTE: 'MUTE',
  CH_UP: 'CH_UP',
  CH_DOWN: 'CH_DOWN',
  UP: 'UP',
  DOWN: 'DOWN',
  LEFT: 'LEFT',
  RIGHT: 'RIGHT',
  OK: 'OK',
  BACK: 'BACK',
  HOME: 'HOME',
  MENU: 'MENU',
  SOURCE: 'SOURCE',
  INFO: 'INFO',
  SETTINGS: 'SETTINGS',
  PLAY: 'PLAY',
  PAUSE: 'PAUSE',
  STOP: 'STOP',
  REWIND: 'REWIND',
  FAST_FORWARD: 'FAST_FORWARD',
  NUM_0: 'NUM_0',
  NUM_1: 'NUM_1',
  NUM_2: 'NUM_2',
  NUM_3: 'NUM_3',
  NUM_4: 'NUM_4',
  NUM_5: 'NUM_5',
  NUM_6: 'NUM_6',
  NUM_7: 'NUM_7',
  NUM_8: 'NUM_8',
  NUM_9: 'NUM_9',
  COLOR_RED: 'COLOR_RED',
  COLOR_GREEN: 'COLOR_GREEN',
  COLOR_YELLOW: 'COLOR_YELLOW',
  COLOR_BLUE: 'COLOR_BLUE',
  NETFLIX: 'NETFLIX',
  YOUTUBE: 'YOUTUBE',
  PRIME: 'PRIME',
  DISNEY: 'DISNEY'
});

export const VALID_COMMANDS = new Set(Object.values(COMMANDS));

export function isValidCommand(command) {
  return typeof command === 'string' && VALID_COMMANDS.has(command);
}
