// SPDX-License-Identifier: GPL-2.0-or-later
//
// Keeps a placed window in its zone. A window put into a half or a quarter is
// an ordinary floating window, so the app may change its own size afterwards:
// GNOME Terminal, for one, snaps its height to whole text rows and loses a row
// every time it does, so a terminal placed on the side shrinks step by step.
//
// A lock watches the window through a Mutter external constraint, which sees
// every request to move or resize it and what kind it is. When the app
// changes its own size (a resize without a move: on Wayland apps cannot move
// themselves), the lock puts the window straight back into its zone, the way
// placing it did. It lets go as soon as anything else positions the window:
// you drag or resize it, it is maximized, made fullscreen or tiled, moved to
// another screen, placed again, or the screens change. It never holds a window
// back from you, only from itself.
//
// (The constraint could change the rectangle itself, but GJS hands it over as
// a copy, so the lock reacts right after the change instead.)

import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Meta from 'gi://Meta';

const Flags = Meta.ExternalConstraintFlags;

// An app that answers being put back with another size of its own, right away
// and again and again, cannot or will not fit the zone: the lock gives up
// instead of looping. An app that only drifts now and then (a terminal on a
// key press) is put back every time.
const REFUSAL_MS = 100;
const MAX_REFUSALS = 10;

const ZoneWatcher = GObject.registerClass({
    Implements: [Meta.ExternalConstraint],
}, class ZoneWatcher extends GObject.Object {
    _init(rect, {onResized, onMoved}) {
        super._init();
        this._rect = rect;
        this._onResized = onResized;
        this._onMoved = onMoved;
        this.active = true;
        this.restoring = false;   // true while the lock itself moves the window
    }

    vfunc_constrain(_window, info) {
        if (!this.active || this.restoring)
            return false;
        const r = info.new_rect;
        if (info.flags & Flags.MOVE) {
            this.active = false;
            this._onMoved();
        } else if (info.flags & Flags.RESIZE &&
                   (r.width !== this._rect.w || r.height !== this._rect.h)) {
            this._onResized();
        }
        return false;
    }
});

export class ZoneLocks {
    constructor() {
        this._locks = new Map();   // Meta.Window -> lock, see hold()
        this._displaySignals = [
            global.display.connect('grab-op-begin', (_d, win) => this.release(win)),
            global.display.connect('workareas-changed', () => this.releaseAll()),
        ];
    }

    /** Whether the window is held in a zone (used by the tests). */
    holds(win) {
        return this._locks.get(win)?.watcher.active ?? false;
    }

    /**
     * Holds a window at a frame rectangle until something else moves it.
     *
     * @param {Meta.Window} win - the window
     * @param {{x: number, y: number, w: number, h: number}} rect - its zone
     */
    hold(win, rect) {
        this.release(win);
        const lock = {rect, signals: [], restoreId: 0, idleId: 0, lastRestore: -Infinity, refusals: 0};
        // The constraint must not be removed or the window moved while Mutter
        // runs it, so both wait for the next idle moment.
        lock.watcher = new ZoneWatcher(rect, {
            onResized: () => {
                lock.restoreId ||= GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
                    lock.restoreId = 0;
                    this._restore(win, lock);
                    return GLib.SOURCE_REMOVE;
                });
            },
            onMoved: () => {
                lock.idleId ||= GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
                    lock.idleId = 0;
                    this.release(win);
                    return GLib.SOURCE_REMOVE;
                });
            },
        });
        const release = () => this.release(win);
        lock.signals = ['unmanaging', 'notify::maximized-horizontally',
            'notify::maximized-vertically', 'notify::fullscreen']
            .map(s => win.connect(s, release));
        win.add_external_constraint(lock.watcher);
        this._locks.set(win, lock);
    }

    _restore(win, lock) {
        if (this._locks.get(win) !== lock)
            return;
        const now = GLib.get_monotonic_time() / 1000;
        lock.refusals = now - lock.lastRestore < REFUSAL_MS ? lock.refusals + 1 : 0;
        if (lock.refusals >= MAX_REFUSALS) {
            this.release(win);
            return;
        }
        lock.lastRestore = now;
        const r = lock.rect;
        lock.watcher.restoring = true;
        try {
            win.move_resize_frame(false, r.x, r.y, r.w, r.h);
        } finally {
            lock.watcher.restoring = false;
        }
    }

    release(win) {
        const lock = win && this._locks.get(win);
        if (!lock)
            return;
        this._locks.delete(win);
        lock.watcher.active = false;
        for (const id of [lock.restoreId, lock.idleId].filter(Boolean))
            GLib.source_remove(id);
        for (const id of lock.signals)
            win.disconnect(id);
        win.remove_external_constraint(lock.watcher);
    }

    releaseAll() {
        for (const win of [...this._locks.keys()])
            this.release(win);
    }

    destroy() {
        this.releaseAll();
        for (const id of this._displaySignals)
            global.display.disconnect(id);
        this._displaySignals = [];
    }
}
