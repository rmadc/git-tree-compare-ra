# Git Tree Compare, patched

A patch stack on [letmaik/vscode-git-tree-compare](https://github.com/letmaik/vscode-git-tree-compare)
(MIT). This repo holds only the changes; upstream's code is fetched at build time.

| Patch | Change |
| --- | --- |
| 0001 | Repository names are highlighted, which VS Code draws as bold |
| 0002 | Repositories are sorted by folder name |
| 0003 | No base ref row (so no context menu on it), and a single repository is still named |
| 0004 | All repositories start loading at once |
| 0005 | A **Check for updates** button that runs the bundled `update.ps1` |

## How updates happen

`.github/workflows/build.yml` looks for a new upstream tag daily. If there is
one it applies the patches, tests them, packages, merges the new pin in
`upstream.txt` through a pull request and publishes a release. If anything fails,
nothing is merged or released, and the run fails again each day until fixed.

## Updating this PC

```powershell
./update.ps1                  # install the newest release
./update.ps1 -CheckOnly
./update.ps1 -Rollback
./update.ps1 -CreateShortcut  # desktop shortcut
```

Needs `gh` (signed in), `git` and `code`.

## Changing a patch

```sh
git clone https://github.com/letmaik/vscode-git-tree-compare && cd vscode-git-tree-compare
git switch -c work "$(cat ../vscode-git-tree-compare-patches/upstream.txt)"
git am --3way ../vscode-git-tree-compare-patches/patches/*.patch
# edit, commit, then:
git format-patch --zero-commit -N <tag> -o ../vscode-git-tree-compare-patches/patches
```

`./build.sh` builds locally (needs Node).
