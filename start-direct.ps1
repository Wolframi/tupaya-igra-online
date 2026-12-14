param(
    [ValidateRange(1, 65535)]
    [int]$Port = 5000
)

$ErrorActionPreference = 'Stop'

function Test-GamePage([string]$Url) {
    $page = curl.exe --noproxy '*' --fail --silent --max-time 2 $Url
    return ($LASTEXITCODE -eq 0 -and ($page -join "`n") -match 'id="trail-stops"')
}

$localUrl = "http://127.0.0.1:$Port/"
if (-not (Test-GamePage $localUrl)) {
    $node = (Get-Command node.exe).Source
    $package = Get-Content -Raw -LiteralPath (Join-Path $PSScriptRoot 'package.json') | ConvertFrom-Json
    $missingDependencies = $package.dependencies.PSObject.Properties.Name | Where-Object {
        -not (Test-Path -LiteralPath (Join-Path $PSScriptRoot "node_modules/$_/package.json"))
    }
    if ($missingDependencies) {
        npm.cmd ci --prefix $PSScriptRoot
        if ($LASTEXITCODE -ne 0) {
            throw 'npm ci failed.'
        }
    }

    $env:PORT = [string]$Port
    $logBase = Join-Path ([System.IO.Path]::GetTempPath()) "tupaya-igra-online-$Port-$PID"
    $server = Start-Process -FilePath $node -ArgumentList 'server.js' -WorkingDirectory $PSScriptRoot `
        -WindowStyle Hidden -RedirectStandardOutput "$logBase.out.log" `
        -RedirectStandardError "$logBase.err.log" -PassThru

    $ready = $false
    for ($attempt = 0; $attempt -lt 20; $attempt++) {
        if (Test-GamePage $localUrl) {
            $ready = $true
            break
        }
        if ($server.HasExited) { break }
        Start-Sleep -Milliseconds 250
    }
    if (-not $ready) {
        throw "The game did not start on TCP port $Port. Check $logBase.err.log."
    }
}
Write-Host "Game running at $localUrl"

$route = Get-NetRoute -AddressFamily IPv4 -DestinationPrefix '0.0.0.0/0' |
    Where-Object { $_.NextHop -ne '0.0.0.0' } |
    Sort-Object -Property { $_.RouteMetric + $_.InterfaceMetric } |
    Select-Object -First 1
if (-not $route) {
    throw 'No IPv4 gateway found.'
}
$lanAddress = Get-NetIPAddress -AddressFamily IPv4 -InterfaceIndex $route.InterfaceIndex |
    Where-Object { $_.AddressState -eq 'Preferred' -and -not $_.SkipAsSource } |
    Select-Object -First 1 -ExpandProperty IPAddress
if (-not $lanAddress -or -not (Test-GamePage "http://${lanAddress}:$Port/")) {
    throw 'The game is not reachable on the network interface connected to the router.'
}

$router = New-Object -ComObject HNetCfg.NATUPnP
$mappings = $router.StaticPortMappingCollection
if ($null -eq $mappings) {
    throw "UPnP is unavailable. Forward TCP port $Port to ${lanAddress}:$Port on the router."
}
$mapping = $mappings | Where-Object { $_.ExternalPort -eq $Port -and $_.Protocol -eq 'TCP' }
if ($null -eq $mapping) {
    $mapping = $mappings.Add($Port, 'TCP', $Port, $lanAddress, $true, 'Tupaya Igra Online')
}
if ($mapping.InternalClient -ne $lanAddress -or $mapping.InternalPort -ne $Port -or -not $mapping.Enabled) {
    throw "An existing UPnP rule for TCP port $Port does not forward to ${lanAddress}:$Port."
}

Write-Host "Internet address http://$($mapping.ExternalIPAddress):$Port/"
