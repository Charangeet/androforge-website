#Requires -Version 7.4
# Run from a source checkout with Node.js 24.
param(
    [Parameter(Mandatory)]
    [string]$AssetPack
)

$ErrorActionPreference = 'Stop'
$assetPackPath = (Resolve-Path -LiteralPath $AssetPack).Path
$expectedPackHash = 'E9F8CEC8C0E0699AF90E8613248ECC174F93B6C1AC07CB4BB85B3DD938853597'
if ((Get-FileHash -LiteralPath $assetPackPath).Hash -ne $expectedPackHash) {
    throw 'Expected the approved androforge-runtime-assets-1eef9a1.zip asset pack.'
}

Push-Location (Join-Path $PSScriptRoot '..')
try {
    $publicRoot = (Get-Item -LiteralPath 'public').FullName
    $assets = @{}
    $trackedPublic = @(git ls-files -- public)
    if ($LASTEXITCODE -ne 0) { throw 'Could not list tracked public assets.' }
    foreach ($path in $trackedPublic) {
        $assets[$path] = (Get-FileHash -LiteralPath $path).Hash
    }

    $archive = [IO.Compression.ZipFile]::OpenRead($assetPackPath)
    try {
        foreach ($entry in $archive.Entries) {
            $path = $entry.FullName
            if ($path -notmatch '^public/(?:[\w.-]+/)*[\w.-]+$' -or ($path -split '/') -contains '..') {
                throw "Unexpected path in runtime asset pack: $path"
            }
            # Git is authoritative for assets added to the source after this pack was released.
            if ($assets.ContainsKey($path)) { continue }
            $source = $entry.Open()
            try { $hash = (Get-FileHash -InputStream $source).Hash }
            finally { $source.Dispose() }
            $destination = Join-Path $publicRoot $path.Substring('public/'.Length)
            if (Test-Path -LiteralPath $destination) {
                if ((Get-FileHash -LiteralPath $destination).Hash -ne $hash) {
                    throw "Asset pack conflicts with existing file: $path"
                }
            } else {
                New-Item -ItemType Directory -Path (Split-Path -Parent $destination) -Force | Out-Null
                [IO.Compression.ZipFileExtensions]::ExtractToFile($entry, $destination, $false)
            }
            $assets[$path] = $hash
        }
    }
    finally { $archive.Dispose() }

    $assetPattern = '["''(](/[\w./-]+\.(?:webp|png|jpe?g|svg|wav|woff2?|ttf|pdf))(?=[\s)"'';])'
    foreach ($file in Get-ChildItem app -Recurse -File -Include '*.ts','*.tsx','*.css') {
        $contents = Get-Content -LiteralPath $file.FullName -Raw
        foreach ($reference in [regex]::Matches($contents, $assetPattern)) {
            if (!$assets.ContainsKey('public' + $reference.Groups[1].Value)) {
                throw "Asset required by $($file.Name) is missing: $($reference.Groups[1].Value)"
            }
        }
    }

    npm ci
    if ($LASTEXITCODE -ne 0) { throw 'npm ci failed.' }
    npm run build
    if ($LASTEXITCODE -ne 0) { throw 'Production build failed.' }

    $listener = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback, 0)
    $listener.Start()
    $port = $listener.LocalEndpoint.Port
    $listener.Stop()
    $origin = "http://127.0.0.1:$port"
    $startOptions = @{
        FilePath = 'node'
        ArgumentList = @('node_modules/next/dist/bin/next', 'start', '--hostname', '127.0.0.1', '--port', $port)
        PassThru = $true
        Environment = @{ STAGING_DISABLE_EMAIL = 'true' }
    }
    if ($IsWindows) { $startOptions.WindowStyle = 'Hidden' }
    $server = Start-Process @startOptions
    try {
        $ready = $false
        $deadline = [DateTime]::UtcNow.AddSeconds(20)
        while (!$ready -and !$server.HasExited -and [DateTime]::UtcNow -lt $deadline) {
            try {
                $ready = (Invoke-WebRequest "$origin/api/health" -TimeoutSec 2).StatusCode -eq 200
            }
            catch { Start-Sleep -Milliseconds 200 }
        }
        if (!$ready) { throw 'The local production server did not start.' }

        foreach ($path in ($assets.Keys | Sort-Object)) {
            $response = Invoke-WebRequest ($origin + $path.Substring('public'.Length)) -TimeoutSec 10
            if ($response.StatusCode -ne 200 -or (Get-FileHash -InputStream $response.RawContentStream).Hash -ne $assets[$path]) {
                throw "Production server did not return the expected file: $path"
            }
        }
        Write-Output "Production build passed and all $($assets.Count) public files matched their expected bytes."
    }
    finally {
        if (!$server.HasExited) { Stop-Process -Id $server.Id }
    }
}
finally { Pop-Location }
