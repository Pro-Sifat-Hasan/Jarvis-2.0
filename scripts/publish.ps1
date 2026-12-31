# For the maintainer: checks this folder and pushes it to GitHub.
#   scripts\publish.ps1 "feat: what changed"
# Stops when a file is broken, a secret is found, or a word from private-words.txt appears.
param([Parameter(Mandatory)][string]$Message)
$root = Split-Path $PSScriptRoot
Set-Location $root
foreach ($f in @(Get-ChildItem *.mjs) + @(Get-ChildItem src, test -Recurse -Filter *.mjs)) { node --check $f.FullName; if ($LASTEXITCODE) { throw "$($f.Name) has an error" } }
git add -A
if (Test-Path private-words.txt) {
  $found = git grep --cached -n -i -F -f private-words.txt -- ':!package-lock.json'
  if ($found) { $found; throw 'Private words found. Nothing was published.' }
}
$ids = git grep --cached -n -E '(^|[^0-9])[0-9]{17,20}([^0-9]|$)' -- ':!package-lock.json'
if ($ids) { $ids; throw 'A Discord id was found. Nothing was published.' }
gitleaks git --staged --no-banner --redact .
if ($LASTEXITCODE) { throw 'The secret scan stopped it. Nothing was published.' }
git commit -q -m $Message
if ($LASTEXITCODE) { throw 'Nothing to publish.' }
git push -q
if ($LASTEXITCODE) { throw 'Saved here, but the push failed.' }
Write-Host 'Published.'
