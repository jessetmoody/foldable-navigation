# Foldable Navigation

Brings the floating bottom navigation bar back to Obsidian on Android foldables and tablets.

When a foldable phone such as the Motorola Razr Fold is unfolded, Obsidian switches to its tablet layout. You get the wide workspace and tab bar, but you lose the floating navigation buttons from the phone layout. Foldable Navigation adds them back on top of the tablet layout, so you get both.

## Features

- A floating pill-shaped bar at the bottom of the screen, styled like Obsidian's own mobile navigation.
- **Back** and **Forward**, which grey out when there is no history.
- **Search**, which opens global search.
- **New tab** (+).
- **Tabs**, showing how many tabs are open. Tap it for a full-screen grid of tab previews, like the phone layout's tab view. The cards sit at the bottom of the screen, within easy reach of your thumbs. Tap a card to switch to that tab, or tap × to close it. The bar along the bottom has New tab, a tab count with **Close other tabs** and **Close all tabs**, and Done.
- **Menu** (☰), a bottom sheet with your ribbon actions, including ones added by other plugins.
- The bar appears only when the workspace is wide enough, so it stays out of the way when the phone is folded.
- It hides while the on-screen keyboard is open.
- Every button can be turned on or off in the settings.

## Installation

### From Community plugins

1. Open **Settings → Community plugins** and turn off Restricted mode if it's on.
2. Select **Browse**, search for **Foldable Navigation**, then install and enable it.

### Manually

1. Download `main.js`, `manifest.json` and `styles.css` from the [latest release](https://github.com/jessetmoody/foldable-navigation/releases/latest).
2. Put them in `<your vault>/.obsidian/plugins/foldable-navigation/`.
3. Restart Obsidian, then enable **Foldable Navigation** under **Settings → Community plugins**.

## Settings

| Setting | What it does |
| --- | --- |
| Enable floating navigation | Master on/off switch. |
| Android only | Shows the bar only in the Android app. Turn this off to try it on desktop. |
| Minimum workspace width | The bar appears at or above this width, in CSS pixels (default 700). If the bar doesn't appear when your device is unfolded, lower this number. |
| Show … button | Shows or hides each button. |
| Hide when keyboard is open | Hides the bar while typing. |
| Include sidebar panes in tab switcher | Also lists sidebar views, such as the file explorer, in the tab switcher. |
| Show tab previews in tab switcher | Shows part of each open note on its card. Other kinds of tab show an icon. Turn this off to show icons for every tab. |
| Tab preview shows | Whether a card shows the end of the note (default) or its start. |
| Search / New tab command ID | Overrides the command a button runs. **Browse command IDs** lists every installed command; tap one to copy its ID. |

## Commands

- **Toggle floating navigation**
- **Show floating navigation**
- **Open floating tab switcher**
- **Show command IDs (for troubleshooting buttons)**

## Limitations

- The bar is drawn by the plugin. It does not switch Obsidian back to its phone layout or reuse Obsidian's own navigation component.
- Whether the device is unfolded is judged from the screen width, not from Android's fold sensor. You can adjust the threshold in the settings.
- The menu sheet, the greyed-out back and forward buttons and a few command lookups use parts of Obsidian that aren't in its official plugin API. If an Obsidian update changes them, the plugin falls back to simpler behaviour, such as showing only the quick switcher and command palette in the menu.

## Privacy

The plugin makes no network requests and never changes your files. To draw tab previews, it reads each open note on your device. Embedded notes and remote images are left out of previews, and code blocks are shown as plain text, so plugins like Dataview don't run inside them.

## Support

Report bugs and request features on [GitHub Issues](https://github.com/jessetmoody/foldable-navigation/issues).

## License

[MIT](LICENSE) © 2026 Jesse Moody
