// panels.js - finds flight instrument panels and keeps track of all of them (one, two, or more).
//
//   const panels = new FlightPanels();
//   button.onclick = async () => {
//     const { panel, buttons } = await panels.connectPanel();   // screen chooser, then the buttons chooser
//     if (buttons === 'needs-click') step2Button.hidden = false; // Chrome wants one more click for the buttons
//   };
//   step2Button.onclick = () => panels.connectButtons();
//   await panels.reconnect();        // after a reload: reopens every panel this site may already use, no chooser
//
// Why two choosers: the browser shows the screen + LEDs (WebUSB) and the buttons + knobs (WebHID) as two separate
// permission requests. Each request needs a fresh click ("user activation"); the first chooser often uses it up, so
// the second may be refused. connectPanel() tries both in a row and tells you when it needs that one extra click.
//
// Every physical panel becomes one FlightPanel (panel.js) with its own id, picture, LEDs and events.
//
// Panel ids: the USB serial number when the panel reports one, otherwise "panel 1", "panel 2"... in the order
// they were connected. Show the id in your page so you can label the real panels.
//
// Linking buttons to screens: the buttons arrive through WebHID as a separate device, and WebHID does not tell
// us the serial number. With one panel that's no problem. With several, each unlinked screen asks you to press a
// different button ("Press S1", "Press S2", ...); whichever button you press tells us which screen it belongs to.
//
// Events (FlightPanels is an EventTarget):
//   'connect'     detail { panel }                 a panel's screen is ready
//   'disconnect'  detail { panel }                 a panel was unplugged or closed
//   'buttons'     detail { panel }                 a panel's buttons and knobs are linked
//   'pairing'     detail { panel, button }         please show "press <button>" on this panel (drawn for you
//                                                  automatically when the browser has OffscreenCanvas)
//   'log' / 'error'  detail { panel?, message }
import { FlightPanel } from './panel.js';
import { VENDOR_ID, PRODUCT_ID, W, H, reportMask, BITS } from './protocol.js';

export const FILTERS = [{ vendorId: VENDOR_ID, productId: PRODUCT_ID }];
const isPanel = (d) => d.vendorId === VENDOR_ID && d.productId === PRODUCT_ID;
const SOFT = ['S1', 'S2', 'S3', 'S4', 'S5', 'S6'];

export class FlightPanels extends EventTarget {
  /**
   * @param {object} [o]  { usb, hid } default to navigator.usb / navigator.hid (tests pass mocks);
   *                      every other option (minFrameMs, flip, rgb, reverseKnobs) is passed to each FlightPanel.
   *                      drawPrompts: false to draw the "press any button" / "wait" pairing screens yourself.
   */
  constructor(o = {}) {
    super();
    const { usb, hid, drawPrompts = true, ...panelOptions } = o;
    this.usb = usb !== undefined ? usb : globalThis.navigator?.usb;
    this.hid = hid !== undefined ? hid : globalThis.navigator?.hid;
    this.panelOptions = panelOptions;
    this.drawPrompts = drawPrompts;
    this.panels = [];            // every open panel, in connection order
    this.count = 0;              // how many panels were ever connected (for "panel N" ids)
    this.waitingButtons = [];    // HID devices not linked to a screen yet
    this.usb?.addEventListener?.('disconnect', (e) => this._usbGone(e.device));
    this.hid?.addEventListener?.('disconnect', (e) => this._hidGone(e.device));
  }

  /** What this browser can do. WebUSB is needed for the screens, WebHID for the buttons and knobs. */
  static support() {
    const n = globalThis.navigator || {};
    return { usb: !!n.usb, hid: !!n.hid, secure: globalThis.isSecureContext !== false };
  }

  _emit(type, detail) { const e = new Event(type); e.detail = detail; this.dispatchEvent(e); }

  /** Show the browser's USB chooser (must be called from a click), open the chosen panel and return it. */
  async connect() {
    if (!this.usb) throw new Error('This browser has no WebUSB. Use Chrome or Edge on a secure (https) page.');
    const device = await this.usb.requestDevice({ filters: FILTERS });
    return this._add(device);
  }

  /**
   * One click, whole panel: the USB chooser (screen + LEDs), then the HID chooser (buttons + knobs).
   * Call it from a click. Resolves to { panel, buttons } where buttons is
   *   'linked'       buttons and knobs work
   *   'pairing'      several panels: press the S button each screen asks for
   *   'needs-click'  the browser refused the second chooser without a new click: show a "Step 2" button that
   *                  calls connectButtons()
   *   'skipped'      the buttons chooser was closed without picking anything (same remedy as needs-click)
   *   'unsupported'  this browser has no WebHID (screen only)
   * Closing the first (screen) chooser rejects with a NotFoundError, as connect() does.
   */
  async connectPanel() {
    const panel = await this.connect();
    if (!this.hid) return { panel, buttons: 'unsupported' };
    // buttons allowed on an earlier visit link without a chooser
    for (const d of ((await this.hid.getDevices?.()) || []).filter(isPanel)) await this._offerButtons(d);
    if (panel.hidDevice) return { panel, buttons: 'linked' };
    if (!this.buttonsMissing) return { panel, buttons: 'pairing' };
    // Chrome only shows a chooser while the click is still "fresh"; asking anyway would just log an error.
    const activation = globalThis.navigator?.userActivation;
    if (activation && !activation.isActive) return { panel, buttons: 'needs-click' };
    try {
      await this.connectButtons();
    } catch (e) {
      if (e.name === 'SecurityError' || e.name === 'NotAllowedError' || /gesture|activation/i.test(e.message)) return { panel, buttons: 'needs-click' };
      if (e.name === 'NotFoundError' || /No device chosen/.test(e.message)) return { panel, buttons: 'skipped' };
      throw e;
    }
    return { panel, buttons: panel.hidDevice ? 'linked' : 'pairing' };
  }

  /** true when some open screen still needs its buttons allowed (show the "Step 2" button then). */
  get buttonsMissing() {
    if (!this.hid) return false;
    const unlinked = this.panels.filter((p) => p.displayConnected && !p.hidDevice).length;
    this.waitingButtons = this.waitingButtons.filter((h) => h.opened !== false);   // drop closed or forgotten ones
    return unlinked > this.waitingButtons.length;
  }

  /** USB devices this site is already allowed to use (no chooser needed). */
  async permittedDevices() {
    return ((await this.usb?.getDevices?.()) || []).filter(isPanel);
  }

  /** Reopen every panel (screens and buttons) the site may already use. Returns the list of open panels. */
  async reconnect() {
    for (const device of await this.permittedDevices()) {
      try { await this._add(device); } catch (e) { this._emit('error', { message: e.message }); }
    }
    for (const hidDevice of ((await this.hid?.getDevices?.()) || []).filter(isPanel)) this._offerButtons(hidDevice);
    return this.panels;
  }

  /** Show the browser's HID chooser (must be called from a click) and link the chosen buttons to a screen. */
  async connectButtons() {
    if (!this.hid) throw new Error('This browser has no WebHID. Use Chrome or Edge on a secure (https) page.');
    const chosen = await this.hid.requestDevice({ filters: FILTERS });
    if (!chosen.length) throw new Error('No device chosen. If the panel is missing from the list, the browser does not allow its button interface.');
    // Chrome lists every panel under the same name, including ones already linked; say so instead of doing nothing.
    const fresh = chosen.filter((d) => !this.panels.some((p) => p.hidDevice === d));
    if (!fresh.length) {
      const owner = this.panels.find((p) => p.hidDevice === chosen[0]);
      throw new Error(`Those buttons already belong to panel “${owner?.id}”. Chrome shows both panels with the same name: try again and pick the other one.`);
    }
    for (const d of fresh) await this._offerButtons(d);
  }

  /**
   * Unlink every panel's buttons and ask again, one screen at a time ("press any button on this panel"); the buttons
   * that press get that screen. Use it when two panels' buttons ended up crossed (both look the same in Chrome's chooser).
   */
  pairAgain() {
    for (const p of this.panels) {
      delete p.userData.pairButton;
      const hid = p.hidDevice;
      if (!hid) continue;
      p._dropButtons();
      if (!this.waitingButtons.includes(hid)) this.waitingButtons.push(hid);
    }
    this._updatePairing();
  }

  /** Close every panel (LEDs off, screen cleared). */
  async closeAll() {
    for (const p of [...this.panels]) await p.close();
    this.panels = [];
  }

  /** Disconnect one panel and drop the browser's permission for it (USB and HID), e.g. to test the first-time Connect. */
  async forget(panel) {
    const hid = panel.hidDevice;
    await panel.forget();
    this.waitingButtons = this.waitingButtons.filter((h) => h !== hid && h.opened !== false);
    this.panels = this.panels.filter((p) => p !== panel);
    this._emit('disconnect', { panel });
  }

  /**
   * Clean slate: close every panel and drop every USB and HID permission this site has for panels, including buttons
   * that are waiting or ended up on the wrong screen. The next connectPanel() shows both choosers again.
   */
  async forgetAll() {
    for (const p of [...this.panels]) {
      await p.close();
      this.panels = this.panels.filter((x) => x !== p);
      this._emit('disconnect', { panel: p });
    }
    for (const h of this.waitingButtons) { if (h._pairListener) { h.removeEventListener('inputreport', h._pairListener); delete h._pairListener; } }
    this.waitingButtons = [];
    for (const d of ((await this.usb?.getDevices?.()) || []).filter(isPanel)) { try { await d.close?.(); } catch { /* */ } try { await d.forget?.(); } catch { /* */ } }
    for (const d of ((await this.hid?.getDevices?.()) || []).filter(isPanel)) { try { await d.close?.(); } catch { /* */ } try { await d.forget?.(); } catch { /* */ } }
  }

  // ---------------------------------------------------------------- internals
  _idFor(device) {
    this.count++;
    const serial = device.serialNumber || '';
    // a serial number only helps if it is unique among the open panels
    if (serial && !this.panels.some((p) => p.id === serial)) return serial;
    return `panel ${this.count}`;
  }

  async _add(device) {
    const open = this.panels.find((p) => p.usbDevice === device);
    if (open) return open;
    const panel = new FlightPanel(device, { ...this.panelOptions, id: this._idFor(device) });
    for (const t of ['log', 'error']) panel.addEventListener(t, (e) => this._emit(t, e.detail));
    await panel.open();
    this.panels.push(panel);
    this._emit('connect', { panel });
    // buttons that were waiting for a screen (e.g. HID connected first)
    for (const h of [...this.waitingButtons]) this._offerButtons(h);
    return panel;
  }

  async _offerButtons(hidDevice) {
    if (this.panels.some((p) => p.hidDevice === hidDevice)) return;
    if (!hidDevice.opened) await hidDevice.open();
    if (!this.waitingButtons.includes(hidDevice)) this.waitingButtons.push(hidDevice);
    this._updatePairing();
  }

  async _link(panel, hidDevice) {
    this.waitingButtons = this.waitingButtons.filter((h) => h !== hidDevice);
    hidDevice.removeEventListener('inputreport', hidDevice._pairListener);
    await panel.attachButtons(hidDevice);
    if (panel.userData.pairButton) { panel.setLeds(new Array(8).fill(false)); delete panel.userData.pairButton; panel.frame.lastHash = null; }
    this._emit('buttons', { panel });
    this._updatePairing();
  }

  // Decide how waiting buttons find their screen: directly if there is only one choice, otherwise by prompt.
  _updatePairing() {
    const screens = this.panels.filter((p) => p.displayConnected && !p.hidDevice);
    const waiting = this.waitingButtons;
    if (!waiting.length || !screens.length) return;
    // Link without asking only when there is just one panel at all. With two or more, Chrome's buttons chooser shows
    // them all under the same name in a shifting order, so a guess could cross them: ask for a press instead.
    const shown = this.panels.filter((p) => p.displayConnected).length;
    if (shown === 1 && screens.length === 1 && waiting.length === 1) { this._link(screens[0], waiting[0]); return; }
    // Several panels: link them ONE AT A TIME. The active screen says "press any button on this panel" with all its
    // lights on; the others say "wait". Any press from not-yet-linked buttons goes to the active screen. This works
    // for any number of panels (the old "press S1 / S2" scheme ran out at six).
    const active = screens[0];
    screens.forEach((panel, i) => {
      const want = panel === active ? 'ANY' : 'WAIT';
      if (panel.userData.pairButton === want) return;
      panel.userData.pairButton = want;
      if (want === 'ANY') this._emit('pairing', { panel, button: 'any', index: this.panels.indexOf(panel) + 1, total: this.panels.length });
      if (this.drawPrompts) drawPairPrompt(panel, want, this.panels.indexOf(panel) + 1, this.panels.length);
    });
    for (const hidDevice of waiting) {
      if (hidDevice._pairListener) continue;
      hidDevice._pairListener = (e) => {
        const mask = reportMask(new Uint8Array(e.data.buffer, e.data.byteOffset, e.data.byteLength));
        if (!mask) return;                                   // a release, not a press
        const panel = this.panels.find((p) => !p.hidDevice && p.userData.pairButton === 'ANY');
        if (panel) { hidDevice.removeEventListener('inputreport', hidDevice._pairListener); delete hidDevice._pairListener; this._link(panel, hidDevice); }
      };
      hidDevice.addEventListener('inputreport', hidDevice._pairListener);
    }
  }

  _usbGone(device) {
    const panel = this.panels.find((p) => p.usbDevice === device);
    if (!panel) return;
    panel._dropDisplay('Panel unplugged');
    if (panel.hidDevice) { this.waitingButtons = this.waitingButtons.filter((h) => h !== panel.hidDevice); panel._dropButtons(); }
    this.panels = this.panels.filter((p) => p !== panel);
    this._emit('disconnect', { panel });
  }

  _hidGone(hidDevice) {
    this.waitingButtons = this.waitingButtons.filter((h) => h !== hidDevice);
    this.panels.find((p) => p.hidDevice === hidDevice)?._dropButtons();
  }
}

// "Press S2 on this panel" screen, drawn with OffscreenCanvas when the browser has it (not in Node tests).
function drawPairPrompt(panel, state, n, total) {
  if (typeof OffscreenCanvas === 'undefined') return;
  const canvas = new OffscreenCanvas(W, H);
  const g = canvas.getContext('2d');
  g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
  g.textAlign = 'center'; g.textBaseline = 'middle';
  if (state === 'ANY') {
    g.fillStyle = '#fff'; g.font = '600 18px system-ui, sans-serif'; g.fillText('Link this panel\u2019s buttons:', W / 2, 60);
    g.fillStyle = '#ffd166'; g.font = '700 30px system-ui, sans-serif'; g.fillText('press any button', W / 2, 108);
    g.fillText('on this panel', W / 2, 144);
  } else {
    g.fillStyle = '#9aa7b4'; g.font = '600 24px system-ui, sans-serif'; g.fillText('Wait\u2026', W / 2, 100);
    g.font = '500 15px system-ui, sans-serif'; g.fillText('linking another panel first', W / 2, 135);
  }
  g.font = '500 14px system-ui, sans-serif'; g.fillStyle = '#9fd2ff';
  g.fillText(`Panel ${n} of ${total}  \u00b7  id ${panel.id}`, W / 2, 200);
  panel.drawCanvas(canvas);
  panel.setLeds(new Array(8).fill(state === 'ANY'));          // all lights on = this is the one to press
}
