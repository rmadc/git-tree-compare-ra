# Git Tree Compare, patched

A patch stack on [letmaik/vscode-git-tree-compare](https://github.com/letmaik/vscode-git-tree-compare)
(MIT). This repo holds only the changes; upstream's code is fetched at build time.

| Patch | Change |
| --- | --- |
| 0001 | Repository names are highlighted, which VS Code draws as bold |
| 0002 | Repositories are sorted by folder name |
| 0003 | No base ref row (so no context menu on it), and a single repository is still named |
| 0004 | All repositories start loading at once |
| 0005 | A **Check for Updates** button that installs the latest release from inside VS Code |

## How updates happen

`.github/workflows/build.yml` looks for a new upstream tag daily. If there is
one it applies the patches, tests them, packages, merges the new pin in
`upstream.txt` through a pull request and publishes a release. If anything fails,
nothing is merged or released, and the run fails again each day until fixed.

## Installing and updating

First time: download the `.vsix` from the latest release and run
**Extensions: Install from VSIX...**, after uninstalling the Marketplace copy
(both register the same view).

After that, **Check for Updates** (view title bar, the extension's gear menu or
the Command Palette) downloads the latest release, verifies its checksum,
installs it and offers to reload. It also says when the
daily check is switched off, the last run failed or upstream is ahead. GitHub
disables scheduled runs in a public repo after 60 days without activity. To go back, install an older release's `.vsix`.

## Changing a patch

```sh
git clone https://github.com/letmaik/vscode-git-tree-compare && cd vscode-git-tree-compare
git switch -c work "$(cat ../vscode-git-tree-compare-patches/upstream.txt)"
git am --3way ../vscode-git-tree-compare-patches/patches/*.patch
# edit, commit, then:
git format-patch --zero-commit -N <tag> -o ../vscode-git-tree-compare-patches/patches
```

`./build.sh` builds locally (needs Node).
