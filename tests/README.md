# Headless tests

```bash
make test        # or: tests/run-headless.sh
```

`run-headless.sh` starts a separate GNOME Shell with three virtual screens (1920x1080 on the left,
1280x720 in the middle and on the right) and the German keyboard layout, on its own D-Bus session with
its own settings database, data and runtime directories. Nothing in your running session changes.
The desktop icons extension (ding) is switched off there, so screenshots never show your own desktop files.

The driver in `driver/` opens GTK windows (`testwin.js`, needs `gjs` and GTK 4; `shrinkwin.js`, GTK 3) and presses keys by
their position (evdev codes) with a virtual keyboard. It checks:

- no focused window: nothing opens; the overlay holds the keyboard; one key map per screen, on its
  screen, labelled for QWERTZ, the window's screen marked, the window shaded lighter than the rest
- a modifier alone keeps it open; Esc, the shortcut again, another key and a click close without moving
- middle keys maximize, edge keys give halves, corner keys quarters, on all three screens, also from
  maximized and from fullscreen, also with Super still held; the window keeps the focus
- a placed half or quarter stays in its zone while an app shrinks itself (`shrinkwin.js`, GTK 3, does
  what GNOME Terminal does), and a window that is only moved there does shrink; maximizing, moving or
  starting a resize by hand lets go, so do disabling the extension and an app that fights the zone
- `middle-screen` set to a connector moves the middle block there
- the window closing closes the overlay; disable and re-enable; no keyboard grab left behind

It prints one `PASS` or `FAIL` line per check. Screenshots and the shell log go to `tests/out/`.
