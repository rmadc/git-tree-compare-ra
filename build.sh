#!/usr/bin/env bash
# Upstream tag + patches -> dist/*.vsix. Runs in GitHub Actions and in Git Bash.
# Usage: ./build.sh [upstream tag]     (default: the one in upstream.txt)
set -euo pipefail
root=$(cd "$(dirname "$0")" && pwd)
tag=${1:-$(cat "$root/upstream.txt")}
commit=$(git -C "$root" rev-parse HEAD)
build=$(git -C "$root" rev-list --count HEAD)
release="$tag-$build-${commit:0:7}"  # <upstream>-<commit count>-<commit>
work=$(mktemp -d)
trap 'cd "$root"; rm -rf "$work"' EXIT

git -c core.autocrlf=false -c advice.detachedHead=false clone -q --branch "$tag" \
  https://github.com/letmaik/vscode-git-tree-compare "$work/src"
cd "$work/src"
git -c core.autocrlf=false -c user.name=build -c user.email=build@localhost am -q --3way "$root"/patches/*.patch

npm install --ignore-scripts --no-audit --no-fund
# tsc reports type errors inside upstream's dependencies but still emits out/.
# The webpack build during packaging is the check that must pass.
npx tsc -p ./ >/dev/null || true
UPSTREAM=. node --test "$root/test/patches.test.js"

# Own publisher, so the Marketplace never overwrites this build.
RELEASE="$release" BUILD="$build" TAG="$tag" COMMIT="$commit" ROOT="$root" node -e '
  const fs = require("fs"), crypto = require("crypto"), path = require("path");
  const pkg = JSON.parse(fs.readFileSync("package.json"));
  pkg.publisher = "rmadc";
  pkg.name = "git-tree-compare-ra";
  // 1.21.0, build 12 -> 1.21.12; a newer upstream patch release still sorts higher.
  const [major, minor, patch] = pkg.version.split(".").map(Number);
  pkg.version = [major, minor, patch * 1000 + Number(process.env.BUILD)].join(".");
  pkg.displayName = "git-tree-compare-ra";
  // The button is declared here, so no patch has to touch package.json.
  const command = "gitTreeCompare.checkForUpdates";
  pkg.contributes.commands.push({ command, title: "Check for Updates", category: "Git Tree Compare", icon: "$(cloud-download)" });
  // Also in the gear menu on the extension page.
  (pkg.contributes.menus["extension/context"] ??= []).push({ command, when: "extension == rmadc.git-tree-compare-ra", group: "2_configure" });
  pkg.contributes.menus["view/title"].push({ command, when: "view == gitTreeCompare", group: "navigation@99" });
  fs.writeFileSync("package.json", JSON.stringify(pkg, null, 2));
  const dir = path.join(process.env.ROOT, "patches");
  const patches = Object.fromEntries(fs.readdirSync(dir).sort().map((name) =>
    [name, crypto.createHash("sha256").update(fs.readFileSync(path.join(dir, name))).digest("hex")]));
  const { RELEASE: release, TAG: upstream, COMMIT: commit } = process.env;
  fs.writeFileSync("build-info.json", JSON.stringify({ release, upstream, commit, patches }, null, 2));
'
mkdir -p "$root/dist"
rm -f "$root"/dist/*
npx vsce package --allow-missing-repository --out "git-tree-compare-ra-$release.vsix"
cp "git-tree-compare-ra-$release.vsix" "$root/dist/"
cd "$root/dist"
sha256sum ./*.vsix > SHA256SUMS
echo "built $release"
