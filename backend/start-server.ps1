$possibleNodes = @(
  "C:\Users\20232\.cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin\node.exe",
  "node"
)

$nodePath = $null
foreach ($candidate in $possibleNodes) {
  if ($candidate -eq "node") {
    $resolved = Get-Command node -ErrorAction SilentlyContinue
    if ($resolved) {
      $nodePath = $resolved.Source
      break
    }
  } elseif (Test-Path $candidate) {
    $nodePath = $candidate
    break
  }
}

if (-not $nodePath) {
  Write-Error "Node.js was not found. Please install Node or ensure the Codex runtime exists."
  exit 1
}

& $nodePath (Join-Path $PSScriptRoot "server.js")
