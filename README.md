# mohamed-pet

A desktop pet for Claude Code. It changes pose with what Claude is doing:
thinking when you send a prompt, working while tools run (reading files,
searching the web, running commands), pointing when Claude needs your
permission, celebrating when it finishes, frustrated when a tool fails, yawning
after 5 idle minutes and sleeping after 15.

It shows in two places:

- a **pane** beside the chat (pixel-art SVG versions of the poses, since the
  desktop app's panes draw vector graphics only; a terminal session shows the
  PNGs);
- a small **always-on-top window** with the full-quality PNGs (Windows only,
  `window/pet-window.ps1`, needs Windows PowerShell). Drag it with the mouse;
  right-click to hide it. It opens when a session starts and closes when the
  session ends.

`/pet` shows the pane and the window again.

## Install

At the prompt of a terminal session:

```
/plugin install mohamed-pet --marketplace MohamedElgamal3010/claude-code-pet
```

Answer `y` to add the marketplace, then pick a scope (user scope loads it in
every session, including the desktop app's Code tab).

From a shell:

```
claude plugin install mohamed-pet --marketplace MohamedElgamal3010/claude-code-pet
```

In the desktop app, where `/plugin` does not run: click + next to the prompt
box, then Plugins, Add marketplace with `MohamedElgamal3010/claude-code-pet`,
then Add plugin.

## Customize

Poses per state come from `assets/pet-states.json`; edit it to change which
poses show for each event. Pose images are in `assets/poses/` (240×240 PNG) and
`assets/svg/`.

## Uninstall

```
claude plugin uninstall mohamed-pet
```

The window closes with the mod.

## License

MIT, see [LICENSE](LICENSE).
