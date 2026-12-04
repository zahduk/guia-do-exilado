'use strict';
/**
 * State that more than one module of the main process reads or changes. Always used as `shared.name`,
 * so a change made in one file is seen by the others. What only one module uses stays inside that module.
 */
module.exports = {
  mainWin: null,
  hudWin: null,
  itemWin: null,
  macroWin: null,
  regexWin: null,
  priceWin: null,
  /** Preview of a listing's item (shows next to the price window and ignores the mouse). */
  priceTipWin: null,
  /** PoB2 item comparison overlay window (Shift+C). */
  compareWin: null,
  /** Alarm and note windows over the game, by kind (null when closed). */
  widgetWins: {},
  pobWorker: null,
  trade: null,
  updater: null,
  // Main window over the game (holding ESC or "See route"); minimizes again on a click in the game.
  overGame: false,
  channel: null,
  obs: null,
  // While a chat macro is using the clipboard, item info ignores changes.
  suppressClipUntil: 0,
  configStore: undefined,
  stateStore: undefined,
  config: {},
  lastEnvKey: '',
  // Game state as seen by the log: on the login/character selection screen or inside an area.
  game: { atLogin: false, hasArea: false, campaign: false },
  dragTimer: null,
  forceShowUntil: 0,
  // Hotkeys are only registered while PoE2 is in the foreground (CapsLock goes back to normal outside the game).
  hotkeysActive: false,
  /** Hotkeys Windows refused (another program already uses the combination): shown in Settings. */
  hotkeyConflicts: new Set(),
  lastFg: { available: false, poeFocused: false },
  escHeld: false,
  quitting: false,
};
