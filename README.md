# Window Placement

A small GNOME Shell extension (GNOME 50) for putting the focused window anywhere on any screen with a
single key.

Press <kbd>Super</kbd>+<kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>N</kbd> (meant to be sent by a key remapper,
e.g. keyd for <kbd>Caps</kbd>+<kbd>N</kbd>). All screens go dark, the window you are placing stays a
little lighter, and each screen shows a 3×3 key map:

![Three dimmed screens, each with its 3x3 key map](docs/placement.png)

| | left block | middle block | right block |
|---|---|---|---|
| top row | Q W E | R T Z | U I O |
| middle row | A S D | F G H | J K L |
| bottom row | Y X C | V B N | M , . |

Every screen has its own block, so one key picks screen and spot at once. Inside a block a key's place
is the place on the screen:

- middle key (S, G, K): the whole screen (maximized; restoring works as usual)
- edge keys: the halves (W/T/I top, X/B/, bottom, A/F/J left, D/H/L right)
- corner keys: the quarters

Placement keeps clear of the top bar and the dock and leaves no gaps. The window keeps the focus.

A half or a quarter **stays put**: if the app later changes its own size (GNOME Terminal, for one, snaps
its height to whole text rows and would otherwise lose a row now and then until it is tiny), the window
goes straight back into its zone. This lasts until anything else positions the window: you drag or
resize it, maximize, tile or fullscreen it, move it to another screen, place it again, or the screens
change. An app that refuses the zone size again and again is let go.
<kbd>Esc</kbd>, a click, the shortcut again or any other key closes without moving anything.

Keys are taken by their **position** on the keyboard, so the blocks stay where they are with any layout.
The key maps are labelled for QWERTY and QWERTZ (Z and Y swap on QWERTZ).

## Which screen gets which block

The setting `middle-screen` names the screen that gets the middle block: `'builtin'` (default, the laptop
panel), a connector name such as `'DP-8'`, or `''`. The other screens get the left and the right block:
by side if there is at most one on each side, else from left to right. Without that screen the blocks
follow the arrangement in the display settings (one screen: middle block; two: left and right; three:
left, middle, right). A fourth screen gets no block.

## Settings

```bash
S="gsettings --schemadir $HOME/.local/share/gnome-shell/extensions/window-placement@the16thpythonist.github.io/schemas"
$S set org.gnome.shell.extensions.window-placement show-placement "['<Super>p']"  # shortcut
$S set org.gnome.shell.extensions.window-placement middle-screen 'DP-8'           # screen with RTZ/FGH/VBN
$S set org.gnome.shell.extensions.window-placement dim 0.85                       # how dark the screens get
$S set org.gnome.shell.extensions.window-placement window-dim 0.6                 # how dark the window gets
```

## keyd

With [keyd](https://github.com/rvaiya/keyd) and `capslock = layer(nav)` in `[main]`, the line
`n = M-C-A-n` in `[nav]` (and in `[nav+alt]`, if you have that composite layer) gives
<kbd>Caps</kbd>+<kbd>N</kbd>. Release <kbd>Caps</kbd> before pressing the placement key if the layer
remaps letters (for example IJKL to arrows).

## Build, install, test

```bash
make install   # copy into ~/.local/share/gnome-shell/extensions; log out and in, then enable it
make test      # headless GNOME Shell with three screens, see tests/README.md
make live      # load the current code into the running shell without logging out
```
