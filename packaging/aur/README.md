# AUR package

`PKGBUILD` builds and installs SourceTube on Arch from the newest code on GitHub.

- Try it: run `makepkg -si` in a copy of this folder.
- Remove it: `sudo pacman -R sourcetube-git`

To publish it:

1. Choose a licence for the project, add it as `LICENSE`, and enter it in `PKGBUILD`. Without one, others may not legally pass the app on.
2. Push the code to GitHub. The package is built from there.
3. Make an account on https://aur.archlinux.org and add your SSH key.
4. `git clone ssh://aur@aur.archlinux.org/sourcetube-git.git`, and copy `PKGBUILD` into it.
5. In there, run `makepkg --printsrcinfo > .SRCINFO`, then commit and push both files.
