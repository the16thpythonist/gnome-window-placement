// SPDX-License-Identifier: GPL-2.0-or-later
//
// Window Placement: press the shortcut (Super+Ctrl+Alt+N by default) and all
// screens go dark, with a 3x3 key map on each. One key puts the focused window
// on that screen: middle key = whole screen, edge keys = halves, corner keys =
// quarters. Esc, a click, the shortcut again or any other key closes.

import Clutter from 'gi://Clutter';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import {getInputSourceManager} from 'resource:///org/gnome/shell/ui/status/keyboard.js';

import {BLOCKS, assignBlocks, isFull, keyLabel, keyPosition, zoneRect} from './layout.js';
import {ZoneLocks} from './lock.js';
import {isShortcut} from './util.js';

const PLACE_TYPES = new Set([
    Meta.WindowType.NORMAL,
    Meta.WindowType.DIALOG,
    Meta.WindowType.MODAL_DIALOG,
]);
const MINI_WIDTH = 136;   // px, width of one small screen in the key map
const INSET = 3;          // px between a small screen's edge and its zone

// Keys that never close the overlay (keyd lets go of the shortcut's
// modifiers after the overlay is open).
const MODIFIER_KEYS = new Set([
    Clutter.KEY_Shift_L, Clutter.KEY_Shift_R, Clutter.KEY_Control_L, Clutter.KEY_Control_R,
    Clutter.KEY_Alt_L, Clutter.KEY_Alt_R, Clutter.KEY_Super_L, Clutter.KEY_Super_R,
    Clutter.KEY_Meta_L, Clutter.KEY_Meta_R, Clutter.KEY_Hyper_L, Clutter.KEY_Hyper_R,
    Clutter.KEY_ISO_Level3_Shift, Clutter.KEY_ISO_Level5_Shift, Clutter.KEY_Caps_Lock,
    Clutter.KEY_Num_Lock,
]);

const rectOf = r => ({x: r.x, y: r.y, w: r.width, h: r.height});

// Screens with what the key blocks need to know about them.
function describeMonitors() {
    const manager = global.backend.get_monitor_manager();
    const info = new Map();
    for (const lm of manager.get_logical_monitors()) {
        const m = lm.get_monitors()[0];
        if (m) {
            info.set(lm.get_number(), {
                builtin: m.is_builtin(),
                connector: m.get_connector(),
                name: m.is_builtin() ? 'Laptop' : m.get_display_name() || m.get_connector(),
            });
        }
    }
    return Main.layoutManager.monitors.map(m => ({
        index: m.index, x: m.x, y: m.y, w: m.width, h: m.height,
        builtin: false, connector: '', name: `Screen ${m.index + 1}`,
        ...info.get(m.index),
    }));
}

function currentXkbId() {
    try {
        return getInputSourceManager().currentSource?.xkbId ?? 'us';
    } catch {
        return 'us';
    }
}

/**
 * Puts a window into a zone of a screen.
 *
 * @param {Meta.Window} win - the window
 * @param {number} monitor - screen index
 * @param {number} row - 0..2, see zoneRect
 * @param {number} col - 0..2
 * @param {ZoneLocks} [locks] - holds a half or quarter in place, see lock.js
 */
export function placeWindow(win, monitor, row, col, locks) {
    locks?.release(win);
    if (win.is_fullscreen())
        win.unmake_fullscreen();
    if (win.get_monitor() !== monitor)
        win.move_to_monitor(monitor);
    if (isFull(row, col)) {
        win.maximize();
        return;
    }
    if (win.get_maximize_flags())
        win.unmaximize();
    const r = zoneRect(rectOf(win.get_work_area_for_monitor(monitor)), row, col);
    win.move_resize_frame(true, r.x, r.y, r.w, r.h);
    locks?.hold(win, r);
}

// ---------------------------------------------------------------- overlay

class PlacementOverlay {
    constructor(settings, locks, win, onClosed) {
        this._settings = settings;
        this._locks = locks;
        this._window = win;
        this._onClosed = onClosed;
        this._signals = [];
        this._closed = false;
        this.cards = [];

        const dim = settings.get_double('dim');
        this._actor = new St.Widget({
            style_class: 'window-placement-overlay',
            reactive: true,
            x: 0,
            y: 0,
            width: global.stage.width,
            height: global.stage.height,
            opacity: 0,
        });
        Main.layoutManager.uiGroup.add_child(this._actor);

        // Dark everywhere but the window, which gets its own, lighter shade.
        const f = rectOf(win.get_frame_rect());
        const W = global.stage.width, H = global.stage.height;
        const around = [
            {x: 0, y: 0, w: W, h: f.y},
            {x: 0, y: f.y + f.h, w: W, h: H - f.y - f.h},
            {x: 0, y: f.y, w: f.x, h: f.h},
            {x: f.x + f.w, y: f.y, w: W - f.x - f.w, h: f.h},
        ].filter(r => r.w > 0 && r.h > 0);
        for (const r of around)
            this._shade(r, dim);
        this.highlight = this._shade(f, settings.get_double('window-dim'));

        this.blocks = assignBlocks(describeMonitors(), settings.get_string('middle-screen'));
        const xkbId = currentXkbId();
        for (const m of describeMonitors()) {
            if (this.blocks.has(m.index))
                this._addCard(m, this.blocks.get(m.index), xkbId);
        }

        this._grab = Main.pushModal(this._actor);
        this._actor.connect('key-press-event', (_a, event) => this._onKeyPress(event));
        this._actor.connect('button-release-event', () => {
            this.close();
            return Clutter.EVENT_STOP;
        });

        const close = () => this.close();
        this._connect(win, 'unmanaging', close);
        this._connect(global.workspace_manager, 'active-workspace-changed', close);
        this._connect(Main.overview, 'showing', close);
        this._connect(Main.sessionMode, 'updated', close);
        this._connect(Main.layoutManager, 'monitors-changed', close);

        this._actor.ease({
            opacity: 255,
            duration: 90,
            mode: Clutter.AnimationMode.EASE_OUT_QUAD,
        });
    }

    get closed() {
        return this._closed;
    }

    get window() {
        return this._window;
    }

    _connect(obj, signal, fn) {
        this._signals.push([obj, obj.connect(signal, fn)]);
    }

    _shade(r, alpha) {
        const a = new St.Widget({
            style: `background-color: rgba(0, 0, 0, ${alpha.toFixed(3)});`,
            x: r.x, y: r.y, width: r.w, height: r.h,
        });
        this._actor.add_child(a);
        return a;
    }

    // The key map of one screen: its name and nine small screens, each with
    // its zone filled and the key written in the zone.
    _addCard(m, block, xkbId) {
        const card = new St.BoxLayout({style_class: 'window-placement-card', vertical: true});
        if (m.index === this._window.get_monitor())
            card.add_style_class_name('current');
        card.add_child(new St.Label({style_class: 'window-placement-title', text: m.name}));

        const layout = new Clutter.GridLayout();
        const grid = new St.Widget({style_class: 'window-placement-grid', layout_manager: layout});
        layout.set_row_spacing(10);
        layout.set_column_spacing(10);
        const w = MINI_WIDTH, h = Math.max(48, Math.round(MINI_WIDTH * m.h / m.w));
        const keys = [];
        for (let row = 0; row < 3; row++) {
            for (let col = 0; col < 3; col++) {
                const code = BLOCKS[block][row][col];
                const text = keyLabel(code, xkbId).toUpperCase();
                const screen = new St.Widget({
                    style_class: 'window-placement-screen',
                    width: w, height: h,
                    layout_manager: new Clutter.FixedLayout(),
                });
                const z = zoneRect({x: INSET, y: INSET, w: w - 2 * INSET, h: h - 2 * INSET}, row, col);
                const label = new St.Label({
                    style_class: 'window-placement-key',
                    text,
                    x_align: Clutter.ActorAlign.CENTER,
                    y_align: Clutter.ActorAlign.CENTER,
                });
                screen.add_child(new St.Bin({
                    style_class: 'window-placement-zone',
                    x: z.x, y: z.y, width: z.w, height: z.h,
                    child: label,
                }));
                layout.attach(screen, col, row, 1, 1);
                keys.push({code, row, col, text});
            }
        }
        card.add_child(grid);
        this._actor.add_child(card);

        const area = Main.layoutManager.getWorkAreaForMonitor(m.index);
        const [, cw] = card.get_preferred_width(-1);
        const [, ch] = card.get_preferred_height(cw);
        card.set_position(Math.round(area.x + (area.width - cw) / 2),
            Math.round(area.y + (area.height - ch) / 2));
        this.cards.push({monitor: m.index, block, actor: card, keys});
    }

    _onKeyPress(event) {
        const keysym = event.get_key_symbol();
        if (MODIFIER_KEYS.has(keysym))
            return Clutter.EVENT_STOP;
        if (keysym === Clutter.KEY_Escape || isShortcut(this._settings, 'show-placement', event)) {
            this.close();
            return Clutter.EVENT_STOP;
        }
        const pos = keyPosition(event.get_key_code() - 8);
        const monitor = pos ? [...this.blocks].find(([, b]) => b === pos.block)?.[0] : undefined;
        const win = this._window;
        this.close();
        if (monitor !== undefined) {
            placeWindow(win, monitor, pos.row, pos.col, this._locks);
            win.activate(event.get_time());
        }
        return Clutter.EVENT_STOP;
    }

    close() {
        if (this._closed)
            return;
        this._closed = true;
        for (const [obj, id] of this._signals)
            obj.disconnect(id);
        this._signals = [];
        if (this._grab) {
            Main.popModal(this._grab);
            this._grab = null;
        }
        this._actor.destroy();
        this.cards = [];
        this._onClosed?.(this);
    }
}

// ---------------------------------------------------------------- extension

export default class WindowPlacementExtension extends Extension {
    enable() {
        this._settings = this.getSettings();
        this._locks = new ZoneLocks();
        this._overlay = null;
        Main.wm.addKeybinding('show-placement', this._settings,
            Meta.KeyBindingFlags.IGNORE_AUTOREPEAT,
            Shell.ActionMode.NORMAL,
            () => this.toggle());
    }

    disable() {
        Main.wm.removeKeybinding('show-placement');
        this._overlay?.close();
        this._overlay = null;
        this._locks.destroy();
        this._locks = null;
        this._settings = null;
    }

    // Also used by the tests.
    get overlay() {
        return this._overlay;
    }

    get locks() {
        return this._locks;
    }

    toggle() {
        if (this._overlay) {
            this._overlay.close();
            return;
        }
        const win = global.display.get_focus_window();
        if (!win || !PLACE_TYPES.has(win.get_window_type()) || win.get_title()?.startsWith('@!') ||
            !(win.allows_move() || win.is_fullscreen()))
            return;   // '@!' marks the Desktop Icons (DING) window
        this._overlay = new PlacementOverlay(this._settings, this._locks, win, o => {
            if (this._overlay === o)
                this._overlay = null;
        });
    }
}
