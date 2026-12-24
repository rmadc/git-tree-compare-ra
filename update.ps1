#Requires -Version 7
# Installs the newest patched build of Git Tree Compare, if there is one.
param(
    [switch]$CheckOnly,
    [switch]$Rollback,        # install the release before the newest
    [switch]$CreateShortcut   # put a clickable shortcut on the desktop
)
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
$repo = 'rmadc/vscode-git-tree-compare-patches'
$upstream = 'https://github.com/letmaik/vscode-git-tree-compare'

if ($CreateShortcut) {
    $link = Join-Path ([Environment]::GetFolderPath('Desktop')) 'Update Git Tree Compare.lnk'
    $shortcut = (New-Object -ComObject WScript.Shell).CreateShortcut($link)
    $shortcut.TargetPath = (Get-Command pwsh).Source
    $shortcut.Arguments = "-NoProfile -NoExit -File `"$PSCommandPath`""
    $shortcut.Save()
    Write-Host "Shortcut created: $link"
    return
}

function Get-Installed {
    Get-ChildItem "$HOME\.vscode\extensions\rmadc.git-tree-compare-*\build-info.json" -ErrorAction SilentlyContinue |
        Sort-Object LastWriteTime | Select-Object -Last 1 | ForEach-Object { (Get-Content $_ -Raw | ConvertFrom-Json).release }
}

$installed = Get-Installed
$releases = @(gh release list --repo $repo --limit 2 --json tagName | ConvertFrom-Json)
if (-not $releases) { throw "No release yet: https://github.com/$repo/actions" }
if ($Rollback -and $releases.Count -lt 2) { throw 'There is no earlier release to go back to.' }
$wanted = $releases[$Rollback ? 1 : 0].tagName

$run = gh run list --repo $repo --workflow build.yml --limit 1 --json conclusion,url | ConvertFrom-Json
$newest = git ls-remote --tags --refs $upstream | ForEach-Object { $_ -replace '.*refs/tags/' } |
    Where-Object { $_ -match '^\d+\.\d+\.\d+$' } | Sort-Object { [version]$_ } | Select-Object -Last 1

Write-Host "Installed: $($installed ?? 'none')"
Write-Host "Release:   $wanted"
Write-Host "Upstream:  $newest"
if ($run.conclusion -eq 'failure') {
    Write-Host "The last pipeline run FAILED, so newer work is not released: $($run.url)" -ForegroundColor Red
}
if ($installed -eq $wanted) { Write-Host 'Up to date.' -ForegroundColor Green; return }
if ($CheckOnly) { Write-Host 'An update is available.' -ForegroundColor Yellow; return }

$folder = Join-Path ([IO.Path]::GetTempPath()) "git-tree-compare\$wanted"
gh release download $wanted --repo $repo --dir $folder --clobber
$sum, $file = (Get-Content (Join-Path $folder 'SHA256SUMS')) -split '\s+\*?(?:\./)?', 2
$vsix = Join-Path $folder $file
if ((Get-FileHash $vsix -Algorithm SHA256).Hash -ne $sum) { throw "Checksum mismatch: $vsix" }

# The Marketplace copy registers the same view and commands, so only one can stay.
if (code --list-extensions | Where-Object { $_ -eq 'letmaik.git-tree-compare' }) {
    code --uninstall-extension letmaik.git-tree-compare
}
code --install-extension $vsix --force
if ((Get-Installed) -ne $wanted) { throw 'VS Code did not report the new build.' }
Write-Host "Installed $wanted. Run 'Developer: Reload Window' in VS Code." -ForegroundColor Green
