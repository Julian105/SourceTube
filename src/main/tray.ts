import { Menu, nativeImage, Tray } from 'electron'
import picture from '../../build/icon.png?asset'

interface TrayActions {
  open(): void
  check(): void
  quit(): void
}

let tray: Tray | null = null

/** The icon next to the clock. It is there as long as SourceTube may run without a window. */
export function showTray(wanted: boolean, actions: TrayActions): void {
  if (!wanted) {
    tray?.destroy()
    tray = null
  } else if (!tray) {
    tray = new Tray(nativeImage.createFromPath(picture).resize({ width: 32, height: 32 }))
    tray.setToolTip('SourceTube')
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: 'Open SourceTube', click: actions.open },
      { label: 'Check for new videos', click: actions.check },
      { type: 'separator' },
      { label: 'Quit', click: actions.quit }
    ]))
    tray.on('click', actions.open)
  }
}
