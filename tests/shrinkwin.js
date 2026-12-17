// SPDX-License-Identifier: GPL-2.0-or-later
// A GTK 3 window that keeps making itself shorter, the way GNOME Terminal
// loses a text row each time it snaps its height to whole rows. Every 250 ms
// (or every <ms>) it asks for 23 px less height, down to 200 px. Opened by the
// test driver.
//   gjs tests/shrinkwin.js <title> [<ms>]
imports.gi.versions.Gtk = '3.0';
const {GLib, Gtk} = imports.gi;

Gtk.init(null);
const title = ARGV[0] ?? 'Shrinker';
const win = new Gtk.Window({title, default_width: 600, default_height: 500});
win.add(new Gtk.Label({label: title}));
win.connect('destroy', () => Gtk.main_quit());
win.show_all();
GLib.timeout_add(GLib.PRIORITY_DEFAULT, Number(ARGV[1] ?? 250), () => {
    const [w, h] = win.get_size();
    if (h > 223)
        win.resize(w, h - 23);
    return GLib.SOURCE_CONTINUE;
});
Gtk.main();
