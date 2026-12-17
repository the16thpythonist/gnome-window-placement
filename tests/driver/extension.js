// SPDX-License-Identifier: GPL-2.0-or-later
//
// Test driver for Window Placement. Only ever loaded by tests/run-headless.sh,
// inside a throwaway headless GNOME Shell with three screens (1920x1080 left,
// 1280x720 middle and right) and the German keyboard layout. It opens real GTK
// windows, presses keys by their position on the keyboard (evdev codes), prints
// "WPTEST PASS/FAIL ..." lines and takes screenshots.

import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import Graphene from 'gi://Graphene';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';

const UUID = GLib.getenv('WP_TEST_UUID');
const OUT = GLib.getenv('WP_TEST_OUT');
const REPO = GLib.getenv('WP_TEST_REPO');

const log = msg => console.log(`WPTEST ${msg}`);
const check = (what, ok, detail = '') => log(`${ok ? 'PASS' : 'FAIL'} ${what}${detail ? ` (${detail})` : ''}`);

const sleep = ms => new Promise(resolve => {
    GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
        resolve();
        return GLib.SOURCE_REMOVE;
    });
});

function screenshot(name) {
    return new Promise(resolve => {
        const file = Gio.File.new_for_path(`${OUT}/${name}.png`);
        const stream = file.replace(null, false, Gio.FileCreateFlags.NONE, null);
        new Shell.Screenshot().screenshot(false, stream, (shooter, res) => {
            try {
                shooter.screenshot_finish(res);
            } catch (e) {
                log(`screenshot ${name} failed: ${e}`);
            }
            stream.close(null);
            resolve();
        });
    });
}

let keyboard, pointer;
const now = () => GLib.get_monotonic_time();

function keyval(k, modifiers = []) {
    for (const m of modifiers)
        keyboard.notify_keyval(now(), m, Clutter.KeyState.PRESSED);
    keyboard.notify_keyval(now(), k, Clutter.KeyState.PRESSED);
    keyboard.notify_keyval(now(), k, Clutter.KeyState.RELEASED);
    for (const m of [...modifiers].reverse())
        keyboard.notify_keyval(now(), m, Clutter.KeyState.RELEASED);
}

// A key by its position (evdev code), e.g. 31 = the key labelled S.
function press(code, modifiers = []) {
    for (const m of modifiers)
        keyboard.notify_keyval(now(), m, Clutter.KeyState.PRESSED);
    keyboard.notify_key(now(), code, Clutter.KeyState.PRESSED);
    keyboard.notify_key(now(), code, Clutter.KeyState.RELEASED);
    for (const m of [...modifiers].reverse())
        keyboard.notify_keyval(now(), m, Clutter.KeyState.RELEASED);
}

const K = {Q: 16, W: 17, E: 18, R: 19, T: 20, Z: 21, U: 22, I: 23, O: 24, A: 30, S: 31, D: 32,
    F: 33, G: 34, H: 35, J: 36, K: 37, L: 38, Y: 44, X: 45, C: 46, V: 47, B: 48, N: 49, M: 50,
    COMMA: 51, DOT: 52, ONE: 2};

const SUPER = Clutter.KEY_Super_L;
const MODS = [SUPER, Clutter.KEY_Control_L, Clutter.KEY_Alt_L];
const ext = () => Main.extensionManager.lookup(UUID);
const overlay = () => ext()?.stateObj?.overlay;
const focusTitle = () => global.display.get_focus_window()?.get_title();
const settings = () => ext().stateObj.getSettings();

// The default shortcut, which keyd sends for Caps+N.
async function open() {
    press(K.N, MODS);
    await sleep(300);
    return overlay();
}

function findWindow(title) {
    return global.get_window_actors().map(a => a.meta_window).find(w => w.get_title() === title);
}

async function openWindow(title, argv = ['gjs', '-m', `${REPO}/tests/testwin.js`, title]) {
    const launcher = new Gio.SubprocessLauncher({flags: Gio.SubprocessFlags.NONE});
    launcher.setenv('GDK_BACKEND', 'wayland', true);
    launcher.spawnv(argv);
    for (let i = 0; i < 50; i++) {
        await sleep(100);
        const w = findWindow(title);
        if (w)
            return w;
    }
    throw new Error(`window ${title} did not appear`);
}

const rect = w => {
    const r = w.get_frame_rect();
    return {x: r.x, y: r.y, w: r.width, h: r.height};
};
const fmt = r => `${r.x},${r.y} ${r.w}x${r.h}`;
const area = (w, m) => {
    const a = w.get_work_area_for_monitor(m);
    return {x: a.x, y: a.y, w: a.width, h: a.height};
};
const same = (a, b) => a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;

// Opens the overlay, presses a key, waits until the window has moved.
async function placeWith(code, modifiers = []) {
    const o = await open();
    press(code, modifiers);
    await sleep(700);
    return o;
}

async function run() {
    await sleep(2500);
    const seat = Clutter.get_default_backend().get_default_seat();
    keyboard = seat.create_virtual_device(Clutter.InputDeviceType.KEYBOARD_DEVICE);
    pointer = seat.create_virtual_device(Clutter.InputDeviceType.POINTER_DEVICE);
    Main.overview.hide();
    await sleep(800);

    check('extension is active', ext()?.state === 1, `state ${ext()?.state} ${ext()?.error ?? ''}`);
    check('no window: shortcut shows nothing', !(await open()) && Main.modalCount === 0);

    const mons = [...Main.layoutManager.monitors].sort((a, b) => a.x - b.x).map(m => m.index);
    check('three test screens', mons.length === 3);

    const beta = await openWindow('Beta');
    await sleep(300);
    beta.move_resize_frame(false, 700, 300, 600, 400);
    const win = await openWindow('Alpha');
    await sleep(300);
    win.move_resize_frame(false, 100, 100, 700, 500);
    win.activate(global.get_current_time());
    await sleep(500);
    await screenshot('0-windows');

    // Open: key maps, dimming, the window lighter.
    let o = await open();
    check('the shortcut opens the overlay', !!o && !o.closed);
    check('the overlay holds the keyboard', Main.modalCount === 1);
    check('the focused window is the one placed', o?.window === win);
    const blockOf = i => o.blocks.get(mons[i]);
    check('without a laptop screen the blocks follow the arrangement',
        blockOf(0) === 0 && blockOf(1) === 1 && blockOf(2) === 2, JSON.stringify([...o.blocks]));
    check('one key map per screen', o.cards.length === 3);
    const labels = b => o.cards.find(c => c.block === b)?.keys.map(k => k.text).join('');
    check('key labels follow the German layout (QWERTZ)',
        labels(0) === 'QWEASDYXC' && labels(1) === 'RTZFGHVBN' && labels(2) === 'UIOJKLM,.',
        [0, 1, 2].map(labels).join(' '));
    check('the key map of the window\'s screen is marked',
        o.cards.find(c => c.monitor === win.get_monitor()).actor.has_style_class_name('current'));
    const hl = o.highlight;
    check('the window gets its own, lighter shade',
        same({x: hl.x, y: hl.y, w: hl.width, h: hl.height}, rect(win)) &&
        hl.get_style().includes('0.600'), `${hl.x},${hl.y} ${hl.width}x${hl.height} ${hl.get_style()}`);
    const cardsOnScreens = o.cards.every(c => {
        const m = Main.layoutManager.monitors[c.monitor];
        const [x, y] = c.actor.get_transformed_position();
        const [w, h] = c.actor.get_transformed_size();
        return x >= m.x && y >= m.y && x + w <= m.x + m.width && y + h <= m.y + m.height;
    });
    check('each key map fits on its screen', cardsOnScreens);
    await screenshot('1-overlay');

    // Keys that do not close it, and keys that do.
    keyval(Clutter.KEY_Shift_L);
    await sleep(200);
    check('a modifier alone keeps it open', !o.closed);
    keyval(Clutter.KEY_Escape);
    await sleep(300);
    check('Escape closes', o.closed && Main.modalCount === 0 && same(rect(win), {x: 100, y: 100, w: 700, h: 500}));

    o = await open();
    press(K.N, MODS);
    await sleep(300);
    check('the shortcut again closes', o.closed && !overlay() && Main.modalCount === 0);

    o = await open();
    press(K.ONE);
    await sleep(300);
    check('any other key closes without moving', o.closed && same(rect(win), {x: 100, y: 100, w: 700, h: 500}),
        fmt(rect(win)));

    o = await open();
    pointer.notify_absolute_motion(now(), 1500, 900);
    pointer.notify_button(now(), Clutter.BUTTON_PRIMARY, Clutter.ButtonState.PRESSED);
    pointer.notify_button(now(), Clutter.BUTTON_PRIMARY, Clutter.ButtonState.RELEASED);
    await sleep(300);
    check('a click closes without moving', o.closed && same(rect(win), {x: 100, y: 100, w: 700, h: 500}));

    // Placing.
    o = await placeWith(K.S);
    check('S: whole left screen (maximized)', o.closed && win.is_maximized() && win.get_monitor() === mons[0] &&
        Main.modalCount === 0, `${fmt(rect(win))} max ${win.get_maximize_flags()}`);
    check('the window keeps the focus', focusTitle() === 'Alpha', focusTitle());

    await placeWith(K.W);
    check('W: top half of the left screen, no longer maximized', !win.get_maximize_flags() &&
        same(rect(win), zoneOf(win, mons[0], 0, 1)), `${fmt(rect(win))} want ${fmt(zoneOf(win, mons[0], 0, 1))}`);

    await placeWith(K.C);
    check('C: bottom-right quarter of the left screen', same(rect(win), zoneOf(win, mons[0], 2, 2)),
        `${fmt(rect(win))} want ${fmt(zoneOf(win, mons[0], 2, 2))}`);
    await screenshot('2-quarter');

    await placeWith(K.F);
    check('F: left half of the middle screen', win.get_monitor() === mons[1] &&
        same(rect(win), zoneOf(win, mons[1], 1, 0)), `${fmt(rect(win))} want ${fmt(zoneOf(win, mons[1], 1, 0))}`);

    await placeWith(K.Z);
    check('Z (QWERTZ): top-right quarter of the middle screen', same(rect(win), zoneOf(win, mons[1], 0, 2)),
        `${fmt(rect(win))} want ${fmt(zoneOf(win, mons[1], 0, 2))}`);

    await placeWith(K.K);
    check('K: whole right screen', win.is_maximized() && win.get_monitor() === mons[2], fmt(rect(win)));

    await placeWith(K.DOT);
    check('.: bottom-right quarter of the right screen, from maximized', !win.get_maximize_flags() &&
        win.get_monitor() === mons[2] && same(rect(win), zoneOf(win, mons[2], 2, 2)),
        `${fmt(rect(win))} want ${fmt(zoneOf(win, mons[2], 2, 2))}`);

    await placeWith(K.H, [SUPER]);
    check('a key with Super still held places too', win.get_monitor() === mons[1] &&
        same(rect(win), zoneOf(win, mons[1], 1, 2)), fmt(rect(win)));

    await placeWith(K.Y);
    check('Y (QWERTZ): bottom-left quarter of the left screen', win.get_monitor() === mons[0] &&
        same(rect(win), zoneOf(win, mons[0], 2, 0)), `${fmt(rect(win))} want ${fmt(zoneOf(win, mons[0], 2, 0))}`);

    // From fullscreen.
    win.make_fullscreen();
    await sleep(700);
    const wasFull = win.is_fullscreen();
    await placeWith(K.D);
    check('from fullscreen: D gives the right half', wasFull && !win.is_fullscreen() &&
        same(rect(win), zoneOf(win, mons[0], 1, 2)), `${fmt(rect(win))} want ${fmt(zoneOf(win, mons[0], 1, 2))}`);

    // The middle block on a chosen screen: here the right one by connector.
    const connector = global.backend.get_monitor_manager().get_logical_monitors()
        .find(lm => lm.get_number() === mons[2]).get_monitors()[0].get_connector();
    settings().set_string('middle-screen', connector);
    o = await open();
    check('middle-screen setting: that screen gets RTZ/FGH/VBN, the others QWE and UIO by order',
        o.blocks.get(mons[2]) === 1 && o.blocks.get(mons[0]) === 0 && o.blocks.get(mons[1]) === 2,
        `${connector}: ${JSON.stringify([...o.blocks])}`);
    await screenshot('3-middle-screen');
    press(K.G);
    await sleep(700);
    check('G then fills the chosen screen', win.is_maximized() && win.get_monitor() === mons[2], fmt(rect(win)));
    settings().reset('middle-screen');

    await testLock(mons);

    // The window goes away while the overlay is open.
    beta.activate(global.get_current_time());
    await sleep(300);
    o = await open();
    beta.delete(global.get_current_time());
    await sleep(700);
    check('the window closing closes the overlay', o.closed && Main.modalCount === 0);

    // Disable / enable.
    await Main.extensionManager.disableExtension(UUID);
    await sleep(300);
    win.activate(global.get_current_time());
    await sleep(200);
    press(K.N, MODS);
    await sleep(300);
    check('disabled: the shortcut does nothing', Main.modalCount === 0);
    await Main.extensionManager.enableExtension(UUID);
    await sleep(300);
    o = await open();
    check('enabled again: the shortcut works', !!o && !o.closed);
    keyval(Clutter.KEY_Escape);
    await sleep(300);
    check('no grab left behind', Main.modalCount === 0);
}

// A placed half or quarter stays put while the app shrinks itself (GNOME
// Terminal snapping to whole rows), and is let go once anything else moves it.
async function testLock(mons) {
    const locks = () => ext().stateObj.locks;
    const sh = await openWindow('Shrinker', ['gjs', `${REPO}/tests/shrinkwin.js`, 'Shrinker']);
    await sleep(300);
    sh.move_resize_frame(true, 200, 150, 800, 700);
    sh.activate(global.get_current_time());
    await sleep(800);
    let before = rect(sh);
    await sleep(1000);
    check('control: a window only moved there shrinks itself', rect(sh).h < before.h,
        `${fmt(before)} -> ${fmt(rect(sh))}`);

    await placeWith(K.A);
    let zone = zoneOf(sh, mons[0], 1, 0);
    await sleep(1500);
    check('A: a placed half stays in its zone while the app shrinks itself',
        same(rect(sh), zone) && locks().holds(sh), `${fmt(rect(sh))} want ${fmt(zone)}`);
    await screenshot('4-lock-half');

    await placeWith(K.E);
    zone = zoneOf(sh, mons[0], 0, 2);
    await sleep(1500);
    check('E: placed again, the new quarter is held', same(rect(sh), zone) && locks().holds(sh),
        `${fmt(rect(sh))} want ${fmt(zone)}`);

    sh.maximize();
    await sleep(700);
    check('maximizing it lets go', sh.is_maximized() && !locks().holds(sh), fmt(rect(sh)));
    sh.unmaximize();
    await sleep(700);

    await placeWith(K.Q);
    await sleep(800);
    check('Q: held again', locks().holds(sh));
    sh.move_frame(true, 300, 300);
    await sleep(300);
    before = rect(sh);
    await sleep(1000);
    check('moving it lets go, and it may change its size again',
        !locks().holds(sh) && before.x === 300 && rect(sh).h < before.h,
        `${fmt(before)} -> ${fmt(rect(sh))}`);

    await placeWith(K.D);
    await sleep(800);
    check('D: held again', locks().holds(sh));
    try {
        sh.begin_grab_op(Meta.GrabOp.KEYBOARD_RESIZING_S,
            global.stage.get_context().get_backend().get_pointer_sprite(global.stage), global.get_current_time(),
            new Graphene.Point({x: 0, y: 0}));
        await sleep(300);
        check('starting a resize by hand lets go', !locks().holds(sh));
        keyval(Clutter.KEY_Escape);
        await sleep(300);
    } catch (e) {
        check('starting a resize by hand lets go', false, `begin_grab_op: ${e}`);
    }

    await placeWith(K.D);
    await sleep(800);
    await Main.extensionManager.disableExtension(UUID);
    await sleep(300);
    before = rect(sh);
    await sleep(1000);
    check('disabling the extension lets go', rect(sh).h < before.h, `${fmt(before)} -> ${fmt(rect(sh))}`);
    await Main.extensionManager.enableExtension(UUID);
    await sleep(300);
    sh.delete(global.get_current_time());
    await sleep(500);

    // An app that resizes itself again right after every put-back (it does
    // not fit, say): the lock gives up rather than loop.
    const fight = await openWindow('Fighter', ['gjs', `${REPO}/tests/shrinkwin.js`, 'Fighter', '20']);
    await sleep(300);
    fight.activate(global.get_current_time());
    await sleep(300);
    await placeWith(K.A);
    await sleep(2000);
    check('an app that fights the zone right away is let go', !locks().holds(fight), fmt(rect(fight)));
    fight.delete(global.get_current_time());
    await sleep(500);
}

function zoneOf(win, monitor, row, col) {
    const a = area(win, monitor);
    const w1 = Math.floor(a.w / 2), h1 = Math.floor(a.h / 2);
    const xs = [[a.x, w1], [a.x, a.w], [a.x + w1, a.w - w1]][col];
    const ys = [[a.y, h1], [a.y, a.h], [a.y + h1, a.h - h1]][row];
    return {x: xs[0], y: ys[0], w: xs[1], h: ys[1]};
}

export default class TestDriver extends Extension {
    enable() {
        if (this._started)
            return;
        this._started = true;
        run().catch(e => log(`FAIL driver crashed: ${e}\n${e.stack}`)).finally(() => {
            log('DONE');
            global.context.terminate();
        });
    }

    disable() {}
}
