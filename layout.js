// SPDX-License-Identifier: GPL-2.0-or-later
//
// Which key puts a window where. No GNOME imports, so this file is easy to reason about.
//
// Each screen gets a 3x3 block of keys. A key's place in its block is the
// place on the screen: the middle key fills the screen (maximize), the edge
// keys are the halves, the corner keys the quarters.

// Linux (evdev) key codes, by position on the keyboard; Clutter's hardware
// key codes are these plus 8. Rows top to bottom, keys left to right.
export const BLOCKS = [
    [[16, 17, 18], [30, 31, 32], [44, 45, 46]],   // Q W E / A S D / Z(US) X C
    [[19, 20, 21], [33, 34, 35], [47, 48, 49]],   // R T Y(US) / F G H / V B N
    [[22, 23, 24], [36, 37, 38], [50, 51, 52]],   // U I O / J K L / M , .
];

const US_LABELS = {
    16: 'q', 17: 'w', 18: 'e', 19: 'r', 20: 't', 21: 'y', 22: 'u', 23: 'i', 24: 'o',
    30: 'a', 31: 's', 32: 'd', 33: 'f', 34: 'g', 35: 'h', 36: 'j', 37: 'k', 38: 'l',
    44: 'z', 45: 'x', 46: 'c', 47: 'v', 48: 'b', 49: 'n', 50: 'm', 51: ',', 52: '.',
};

// Layouts that swap Y and Z (QWERTZ).
const QWERTZ = new Set(['de', 'at', 'ch', 'cz', 'sk', 'hu', 'hr', 'si', 'rs', 'ba', 'li', 'lu']);

/**
 * What a key is labelled on the keyboard.
 *
 * @param {number} code - evdev key code
 * @param {string} xkbId - current input source, e.g. 'de' or 'us+intl'
 * @returns {string}
 */
export function keyLabel(code, xkbId = 'us') {
    const layout = (xkbId ?? '').split(/[+(]/)[0];
    if (QWERTZ.has(layout) && (code === 21 || code === 44))
        return code === 21 ? 'z' : 'y';
    return US_LABELS[code] ?? '?';
}

/**
 * Where a key code sits: block and row/column inside it, or null.
 *
 * @param {number} code - evdev key code
 * @returns {{block: number, row: number, col: number}|null}
 */
export function keyPosition(code) {
    for (let block = 0; block < 3; block++) {
        for (let row = 0; row < 3; row++) {
            const col = BLOCKS[block][row].indexOf(code);
            if (col >= 0)
                return {block, row, col};
        }
    }
    return null;
}

/**
 * Hands the key blocks to the screens.
 *
 * The middle block (1) goes to the chosen screen; the others get the left
 * block (0) and the right block (2): by side if there is at most one screen
 * on each side, else from left to right. Without a chosen screen: one screen
 * gets the middle block, two get left and right, three left/middle/right.
 * More than three screens: the extra ones get no block.
 *
 * @param {{index: number, x: number, y: number, builtin: boolean, connector: string}[]} monitors
 * @param {string} middle - 'builtin', a connector name or ''
 * @returns {Map<number, number>} monitor index -> block
 */
export function assignBlocks(monitors, middle) {
    const order = [...monitors].sort((a, b) => a.x - b.x || a.y - b.y);
    const out = new Map();
    let pick = null;
    if (middle === 'builtin')
        pick = order.find(m => m.builtin);
    else if (middle)
        pick = order.find(m => m.connector === middle);

    if (!pick) {
        const blocks = order.length === 1 ? [1] : order.length === 2 ? [0, 2] : [0, 1, 2];
        order.slice(0, 3).forEach((m, i) => out.set(m.index, blocks[i]));
        return out;
    }
    out.set(pick.index, 1);
    const others = order.filter(m => m !== pick);
    const left = others.filter(m => m.x < pick.x);
    const right = others.filter(m => m.x >= pick.x);
    if (left.length <= 1 && right.length <= 1) {
        left.forEach(m => out.set(m.index, 0));
        right.forEach(m => out.set(m.index, 2));
    } else {
        others.slice(0, 2).forEach((m, i) => out.set(m.index, [0, 2][i]));
    }
    return out;
}

/**
 * The rectangle of a zone in a work area. Column 0/1/2 = left half / full
 * width / right half; row 0/1/2 = top half / full height / bottom half.
 *
 * @param {{x: number, y: number, w: number, h: number}} area - work area
 * @param {number} row - 0..2
 * @param {number} col - 0..2
 * @returns {{x: number, y: number, w: number, h: number}}
 */
export function zoneRect(area, row, col) {
    const w1 = Math.floor(area.w / 2), h1 = Math.floor(area.h / 2);
    const xs = [[area.x, w1], [area.x, area.w], [area.x + w1, area.w - w1]][col];
    const ys = [[area.y, h1], [area.y, area.h], [area.y + h1, area.h - h1]][row];
    return {x: xs[0], y: ys[0], w: xs[1], h: ys[1]};
}

/** Whether a zone is the whole screen (the middle key). */
export const isFull = (row, col) => row === 1 && col === 1;
