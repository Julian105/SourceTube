// Puts the packaged app into your home folder and your menu. No admin rights needed.
// Usage: npm run install-app, npm run uninstall-app
import { execFileSync } from 'node:child_process'
import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

const project = join(import.meta.dirname, '..')
const data = process.env.XDG_DATA_HOME || join(homedir(), '.local/share')
const app = join(data, 'sourcetube/SourceTube.AppImage')
const entry = join(data, 'applications/sourcetube.desktop')
const icons = join(data, 'icons/hicolor')
const picture = join(icons, '512x512/apps/sourcetube.png')
const drawing = join(icons, 'scalable/apps/sourcetube.svg')

if (process.argv[2] === 'remove') {
  for (const path of [dirname(app), entry, picture, drawing]) rmSync(path, { recursive: true, force: true })
  refresh()
  console.log('SourceTube was removed from your menu. Your videos and settings are still there.')
} else {
  const { version } = JSON.parse(readFileSync(join(project, 'package.json'), 'utf8'))
  const arch = { x64: 'x86_64', arm64: 'arm64' }[process.arch] ?? process.arch
  const built = join(project, `dist/SourceTube-${version}-${arch}.AppImage`)
  if (!existsSync(built)) {
    console.error(`${built} is missing. Run "npm run package" first.`)
    process.exit(1)
  }
  place(built, app)
  chmodSync(app, 0o755)
  place(join(project, 'build/icon.png'), picture)
  place(join(project, 'build/icon.svg'), drawing)
  mkdirSync(dirname(entry), { recursive: true })
  // Inside the quotes of an Exec line these characters need a backslash, which itself has to be doubled; % is doubled.
  const command = app.replace(/["`$\\]/g, '\\\\$&').replace(/%/g, '%%')
  writeFileSync(entry, `[Desktop Entry]
Type=Application
Name=SourceTube
Comment=Browse YouTube, download videos and watch them offline
Exec="${command}"
Icon=sourcetube
Categories=AudioVideo;Video;Player;
Keywords=YouTube;Video;Download;
StartupWMClass=sourcetube
Terminal=false
`)
  refresh()
  console.log(`SourceTube ${version} is in your menu. If it is open, close it and start it again.`)
}

/** Via a temporary name, so a version that is running is not overwritten in place. */
function place(from, to) {
  mkdirSync(dirname(to), { recursive: true })
  copyFileSync(from, `${to}.new`)
  renameSync(`${to}.new`, to)
}

/** Many desktops notice by themselves, so it does not matter if these are not installed. */
function refresh() {
  for (const [command, ...args] of [['update-desktop-database', dirname(entry)], ['gtk-update-icon-cache', '-q', '-t', '-f', icons]]) {
    try {
      execFileSync(command, args, { stdio: 'ignore' })
    } catch {
      // Not installed, or nothing to do.
    }
  }
}
