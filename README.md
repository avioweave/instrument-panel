<a href="https://avioweave.github.io/"><img src="https://avioweave.github.io/brand/avioweave-icon-rounded.svg" width="32" height="32" alt="AvioWeave" align="left"></a>

# AvioWeave Flight Instrument Panel

<img src="icon.svg" width="72" height="72" alt="icon" align="right">


![AvioWeave Flight Instrument Panel: From browser to cockpit](docs/social-preview-640.jpg)

AvioWeave Flight Instrument Panel. Part of the AvioWeave family of browser-based flight simulator peripherals.
AvioWeave is a collection of open-source libraries that connects physical flight simulator hardware to web browsers,
enabling cross-platform cockpit integration without manufacturer-specific desktop software.

**See the family together:** [AvioWeave Sim](https://github.com/avioweave/sim) is a browser sim where you drive and fly a real county (Warren County, Virginia). Live demo: https://avioweave.github.io/sim/ All AvioWeave libraries: https://github.com/avioweave and https://avioweave.github.io/

This library drives a USB flight instrument panel straight from a web page. The panel is simply a 320 × 240 color
screen with eight LEDs, eight buttons and two knobs, so you can draw **anything** on it: gauges, a map, a clock, a
score. It shows any canvas on the panel's screen, lights its LEDs, and reads its buttons and knobs. Plain JavaScript
modules, no dependencies, no build step.

Works with the **Logitech G Flight Instrument Panel** (formerly Saitek Pro Flight Instrument Panel),
USB id `06A3:A2AE`. Not made, endorsed or supported by Logitech; the names are used only to say which hardware
this talks to.

> Status: 0.1.0. Built from published protocol notes, tested against mock panels and on real panels (see Tested
> hardware).

**Live demo:** https://avioweave.github.io/instrument-panel/ (fly a toy airplane with the keyboard;
add `?mock=1` to try the panel features without hardware).

**Video:** [Real Cockpit Gauges, Running in a Web Browser on a Mac](https://youtu.be/faX8tNWZ3VU)

## What the panel is

The panel is a simple low-resolution display: 320 × 240 pixels, 24-bit color. Next to it are six buttons that can
light up (S1-S6), up and down buttons that also light up, and two rotary encoder knobs.

Every screen update is one full, uncompressed picture (230,400 bytes). There is no partial update, no compression
and no color-depth option. The panel draws nothing by itself: it has no built-in gauges or avionics. Your page
draws everything and sends the finished picture.

This is what the publicly available documentation and open-source projects show (see Sources). We did not and will
not reverse engineer the manufacturer's driver or software.

## About the name

Avio represents aviation, while Weave represents both the World Wide Web and the interconnection of individual
cockpit components into a unified experience.

## Tested hardware

Tested on the Logitech G Saitek Pro Flight Instrument Panel, model number **J-U0008** (USB vendor 0x06a3, product
0xa2ae).

Also seen on a real older Saitek-branded panel with the same USB ids (maker "Saitek", product name "Saitek Fip",
device version 2.1.8): it connects with no changes, every button and both knobs work, and pictures reach its screen.
Its USB layout matches the Logitech panel (a HID interface for the buttons, a vendor-specific interface with one
512-byte bulk endpoint each way for the screen); only the endpoint numbers differ, and the library finds them by type.

| System | Status |
| --- | --- |
| macOS + Chrome | Confirmed with one panel and with two panels at once (model J-U0008), December 2026: custom screen picture, all buttons, both knobs and the button LEDs work. One Connect click sets up both the screen and the buttons. No driver or setup needed. Knob pairing (see "More than one panel") works with two real panels. |
| Windows + Chrome/Edge (Zadig / WinUSB) | Not yet tested on hardware. |
| Linux + Chrome (udev rule) | Not yet tested on hardware. |

## Try the demo

Open `index.html` through any web server (GitHub Pages works as is: static files, relative paths):

```sh
python3 -m http.server 8000     # then open http://localhost:8000/
```

Fly the toy airplane with the keyboard: **W / S** throttle up / down, **↓** pull back (nose up), **↑** push (nose
down), **← / →** bank to turn, **R** back to the runway. To take off, hold W until about 55 knots, then hold ↓.
The six gauges and a clock screen are drawn on canvases; click **Connect panel** and the panel shows the same
picture as the screen. Without a panel the dashboard works on its own, and the Connect button only appears in
browsers that have WebUSB. Add `?mock=1` to the address to try the panel UI with two pretend panels
(`&panels=8` for eight; `?mock=strict` also pretends Chrome refused the second chooser, so the Step 2 button shows).

A newly connected panel starts on the **input test** screen (also mirrored on the page): a picture of the panel's
buttons and knobs that lights up the moment you press or turn one, with click counters, the last event
("Right knob: +1 (clockwise)") and the LED states. Hold UP + DOWN together to leave it.

## Connect, draw, read a knob

```js
import { FlightPanels } from './src/index.js';

const panels = new FlightPanels();
connectButton.onclick = async () => {                 // browsers only show a chooser after a click
  const { panel, buttons } = await panels.connectPanel();   // screen + LEDs (WebUSB), then buttons + knobs (WebHID)
  if (buttons === 'needs-click') step2Button.hidden = false;   // see "One button, two choosers" below
  panel.drawCanvas(myCanvas);                         // any 320x240 canvas; call it as often as you like
  panel.setLed(1, true);                              // LED next to S1
  panel.addEventListener('knob', (e) => console.log(e.detail.knob, e.detail.delta));   // 'right', +1
  panel.addEventListener('button', (e) => console.log(e.detail.control, e.detail.pressed));   // 'S3', true
};
step2Button.onclick = () => panels.connectButtons();  // the buttons chooser on its own
panels.reconnect();                                   // next visit: reopens allowed panels, no clicks at all
```

### One button, two choosers

The browser treats the panel as two devices: the screen and LEDs (WebUSB) and the buttons and knobs (WebHID), and
asks about each in its own window. `connectPanel()` opens both windows one after the other from a single click.
Chrome only opens a chooser while the click is fresh, and the first window can use it up; then `connectPanel()`
returns `buttons: 'needs-click'` (or `'skipped'` if the second window was closed). Show one big button for that,
for example **"Step 2 of 2: allow knobs & buttons"** with the sentence "Chrome asks separately for the screen and
for the buttons, so it needs one more click." `panels.buttonsMissing` says whether it is still needed. On later
visits `reconnect()` reopens both halves from `navigator.usb.getDevices()` / `navigator.hid.getDevices()` without
a click.

## API in short

- `new FlightPanels(options)`: finds panels. Options: `minFrameMs` (default 200), `flip`, `rgb`, `reverseKnobs`,
  `drawPrompts`.
  - `connectPanel()` → `{ panel, buttons }`: both choosers from one click (`buttons`: `linked`, `pairing`,
    `needs-click`, `skipped`, `unsupported`)
  - `connect()` → a `FlightPanel` (the screen chooser only; call it from a click)
  - `connectButtons()` links a panel's buttons and knobs (the buttons chooser only); `buttonsMissing` is true
    while some screen still has no buttons
  - `reconnect()` reopens every panel the site is already allowed to use; `permittedDevices()` lists them
  - `pairAgain()` unlinks every panel's buttons and pairs them again by knob (see "More than one panel")
  - `dialing` lists the buttons waiting for a screen and the number each one dials: `[{ device, value, target }]`
  - `forgetAll()` closes every panel and drops all of the site's panel permissions (clean slate)
  - `forget(panel)` disconnects a panel and drops the browser's permission for it, so the next `connectPanel()`
    shows the choosers again (handy for testing first-time setup)
  - `panels` lists the open panels; events `connect`, `disconnect`, `buttons`, `pairing` `{panel, number}`,
    `dial` `{value, target}`
- `drawPairingScreen(ctx, { number, highlighted, dialing, id })`: the pairing picture, for pages that mirror it or
  draw it themselves (`new FlightPanels({ drawPrompts: false })`)
- `FlightPanel`: one physical panel.
  - `id`: the USB serial number if the panel has one, otherwise `panel 1`, `panel 2`… in connection order
  - `drawCanvas(canvasOrImageData)`: newest picture wins, unchanged pictures are skipped, at most one picture
    every `minFrameMs`
  - `setLed(index, on)` / `setLeds({...})`: 1-6 = S1-S6, 7 = up arrow, 8 = down arrow
  - `clear()`, `close()`, `forget()` (close and drop the browser's permission)
  - events `button` `{control, pressed}`, `knob` `{knob, delta}`, `input` (raw reports), `disconnect`, `error`
  - `userData`: free space for your app (the demo keeps each panel's gauge choice here)
- `createInputTest(panel)`: the setup/debug screen above. `draw(ctx)` paints it on any 320x240 canvas, `onChange`
  fires on every press or turn so you can redraw at once, `wantsExit` is true while UP + DOWN are held.
- `createMockPanels(n, opts)`: pretend panels for tests (`press`, `release`, `click`, `turn`, `frames`, `leds`,
  `pixel`); `{ oneChooserPerClick: true }` refuses a chooser until `userClick()`, like Chrome.

### More than one panel

Every panel is its own `FlightPanel` with its own picture, LEDs and events. Screens are told apart by USB serial
number, or by connection order when there is none; show `panel.id` so you can label the real panels.
The buttons arrive through WebHID, which does not report serial numbers (and Chrome lists every panel under the
same name, in a changing order). With one panel they link by themselves. With several, you pair them with a knob:

1. Every screen without buttons shows its own big number (1, 2, 3 …) and **"Turn a knob on this panel to show 1,
   then press any button"**.
2. Every panel's buttons have their own dial, starting at 1. Turn either knob on a panel: the dial goes up or down
   (after the last number it wraps back to 1), and the screen showing that number turns yellow, says **TARGET** in big letters and lights all 8 LEDs,
   so you can see which screen you are tuned to. Every screen also shows what is being dialed (`Dialing: 3`, or a
   list when several panels are waiting).
3. When the TARGET screen is the one on the same panel, press any button. Those buttons now belong to that screen.

Turning a knob is easier than finding a particular button on panels that aren't bolted down, and it works for any
number of panels (tested with 8 and 18 pretend panels). Numbers don't change while you pair. Pressing while the
dial points at a number that is already linked does nothing, so you can just turn on. If buttons still end up on
the wrong screen, `pairAgain()` starts over. Pairing happens again after a reload when two or more panels are
connected, because the browser gives the button side of the device no serial number to remember it by.

## Browser support

| Browser | Screen + LEDs (WebUSB) | Buttons + knobs (WebHID) |
| --- | --- | --- |
| Chrome, Edge (desktop) | yes | yes |
| Opera and other Chromium browsers | usually | usually |
| Firefox, Safari | no (dashboard only) | no |

Both APIs need a **secure context**: `https://…` or `http://localhost`. Each needs a click on a button the first
time (the browser asks which device to allow); after that `reconnect()` works without asking.

Picture rate: a full screen is 230,400 bytes. The panel's bulk endpoints report 512-byte packets (USB 2.0 high
speed); the real frame rate has not been measured yet. By default the library sends at most one picture every
200 ms (`minFrameMs`), only after the last one arrived, and skips pictures that did not change.

### macOS

Nothing to install and no extra steps. There is no macOS driver for the panel, so no kernel driver holds its
display interface, and Chrome's guidance for macOS is that a site "can connect to the device and claim any
interfaces that aren't claimed by a kernel driver or another application". macOS's own HID driver takes the
button interface, which is exactly what WebHID reads. Quit any other app that talks to the panel first.
(Confirmed on real hardware, December 2026.)

### Windows

The official Saitek/Logitech driver package (DirectOutput) installs its own kernel driver (`SaidA2AE.sys`,
listed as "Flight Instrument Panel (Bulk)") on the panel's display interface, `USB\VID_06A3&PID_A2AE&MI_01`.
Chrome's WebUSB on Windows can only open interfaces that use Microsoft's generic **WinUSB** driver, so while the
Logitech driver owns the interface, `connect()` fails with "Access denied" or "Unable to claim interface". The
buttons (the HID interface) use the built-in Windows HID driver and are not affected.

Two ways around it:

1. **Don't install the Logitech package** on that PC. Windows then has no driver for the display interface; give it
   WinUSB as in step 2.
2. **Switch the display interface to WinUSB with [Zadig](https://zadig.akeo.ie/):** Options → List All Devices,
   pick the panel's **Interface 1** entry (the bulk one, not the HID Interface 0), choose WinUSB, and click
   Replace Driver. The Logitech software can no longer use the panel while it's switched.
   **To switch back:** Device Manager → find the panel's interface (under "Universal Serial Bus devices") →
   Uninstall device, tick "Attempt to remove the driver for this device", unplug the panel, then reinstall or repair
   the Logitech driver package and plug the panel back in.

### Linux

No kernel driver claims the display interface, but your user needs permission to open the device. A udev rule,
for example `/etc/udev/rules.d/70-flight-panel.rules`:

```
SUBSYSTEM=="usb", ATTRS{idVendor}=="06a3", ATTRS{idProduct}=="a2ae", MODE="0660", TAG+="uaccess"
KERNEL=="hidraw*", ATTRS{idVendor}=="06a3", ATTRS{idProduct}=="a2ae", MODE="0660", TAG+="uaccess"
```

then `sudo udevadm control --reload` and replug the panel.

## If something looks wrong

- Picture upside down: `new FlightPanels({ flip: false })`. Red and blue swapped: `{ rgb: true }`.
- Knobs turn the wrong way (some panels are wired backwards): `{ reverseKnobs: true }`.
- Panel missing from the button chooser: the browser blocks its HID interface; the screen still works.
  Listen to the `input` event to see raw reports while testing.

## How it works (protocol)

The panel is a composite USB device:

- **Interface 0, HID**: one interrupt endpoint, 2-byte reports, a big-endian bitmask
  (S1-S6 = bits 8-13, left knob = bits 14-15, up/down = bits 0-1, right knob = bits 2-3; knob bits pulse once per
  click).
- **Interface 1, vendor-specific**: bulk OUT for commands and pictures, bulk IN for replies.

Each command is a 44-byte header of eleven big-endian 32-bit words; word 5 is the request:
`0x0A` init, `0x06` set image (word 2 = 230,400 bytes, the picture follows), `0x18` set LED (word 7 = LED 1-8,
word 8 = on/off), `0x13` clear. Word 1 is 1 for every request after init. The panel answers each command with a
44-byte reply that repeats the request number. Pictures are 320 × 240, 3 bytes per pixel in blue-green-red order,
rows bottom-up (the pixel layout of a 24-bit BMP file).

### Sources

Reimplemented from the documented behavior below; no code was copied from any of them.

- EasyNetDev, **Saitek-FIP** ([GitHub](https://github.com/EasyNetDev/Saitek-FIP),
  [GitLab](https://gitlab.com/EasyNetDev/Saitek-FIP), Apache-2.0): USB captures of the Windows software (init,
  image, LED, clear requests and replies), the pixel layout, and the ~200 ms picture interval.
- leenr, **directoutput-libusb** ([GitHub](https://github.com/leenr/directoutput-libusb), MIT): header field
  layout, request numbers, the HID + vendor interface split and the button bitmask.
- Logitech/Saitek **DirectOutput SDK** documentation (shipped with the Windows driver package, cited only; nothing
  from it is redistributed here): what the panel exposes (soft buttons, LEDs, 320 × 240 24-bit images, pages).
- Chrome for Developers, [Building a device for WebUSB](https://developer.chrome.com/docs/capabilities/build-for-webusb)
  (platform notes on Windows drivers) and the WebUSB spec's blocked interface classes (why buttons use WebHID).

## Tests

```sh
node --test test/                 # library against the mock panels (no hardware, no browser)
node test/browser-demo.mjs URL    # demo page smoke test with Playwright
```

## License

MIT, see [LICENSE](LICENSE).
