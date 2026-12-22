$ErrorActionPreference = "Continue"
$env:npm_config_loglevel = "error"
Set-Location $PSScriptRoot

$toolDir = Join-Path $env:LOCALAPPDATA "locket-wrangler"
$wranglerBin = Join-Path $toolDir "node_modules\.bin\wrangler.cmd"
if (-not (Test-Path -LiteralPath $wranglerBin)) {
    Write-Host "Dang cai dat wrangler vao $toolDir..." -ForegroundColor Cyan
    New-Item -ItemType Directory -Force -Path $toolDir | Out-Null
    & npm install --prefix $toolDir --no-save wrangler 2>&1 | Out-Null
    if ($LASTEXITCODE -ne 0 -or -not (Test-Path -LiteralPath $wranglerBin)) {
        throw "Khong cai dat duoc wrangler CLI."
    }
}

function Invoke-Wrangler {
    param(
        [string[]]$CmdArgs,
        [string]$StdinValue = $null,
        [switch]$Quiet
    )
    $prevPref = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    $lines = @()
    try {
        if ($null -ne $StdinValue) {
            if ($Quiet) {
                $StdinValue | & $wranglerBin @CmdArgs 2>&1 | Out-Null
            } else {
                $StdinValue | & $wranglerBin @CmdArgs 2>&1 | ForEach-Object {
                    $s = [string]$_
                    $lines += $s
                    Write-Host $s
                }
            }
        } else {
            if ($Quiet) {
                & $wranglerBin @CmdArgs 2>&1 | Out-Null
            } else {
                & $wranglerBin @CmdArgs 2>&1 | ForEach-Object {
                    $s = [string]$_
                    $lines += $s
                    Write-Host $s
                }
            }
        }
        $code = $LASTEXITCODE
    } finally {
        $ErrorActionPreference = $prevPref
    }
    return @{ Code = $code; Output = ($lines -join "`n") }
}

Write-Host "=== 1. Kiem tra dang nhap Cloudflare Wrangler ===" -ForegroundColor Cyan
$who = Invoke-Wrangler -CmdArgs @("whoami") -Quiet
if ($who.Code -ne 0) {
    Write-Host "Chua dang nhap Cloudflare — dang mo trinh duyet de bam Allow..." -ForegroundColor Yellow
    & $wranglerBin login
    if ($LASTEXITCODE -ne 0) { throw "Dang nhap Cloudflare that bai." }
} else {
    Write-Host "Da dang nhap Cloudflare OK." -ForegroundColor Green
}

Write-Host "=== 2. Khoi tao KV LOCKET_KV (tu dong bo qua neu da co) ===" -ForegroundColor Cyan
$toml = Get-Content -LiteralPath "wrangler.toml" -Raw -Encoding UTF8
if ($toml -notmatch "LOCKET_KV") {
    $kvRes = Invoke-Wrangler -CmdArgs @("kv", "namespace", "create", "LOCKET_KV")
    if ($kvRes.Output -match 'id\s*=\s*"([a-f0-9]+)"') {
        $kvId = $Matches[1]
        $kvBlock = "`r`n[[kv_namespaces]]`r`nbinding = `"LOCKET_KV`"`r`nid = `"$kvId`"`r`n"
        [System.IO.File]::WriteAllText((Join-Path $PSScriptRoot "wrangler.toml"), ($toml.TrimEnd() + "`r`n" + $kvBlock), (New-Object System.Text.UTF8Encoding($false)))
        Write-Host "Da gan KV namespace id: $kvId" -ForegroundColor Green
    } else {
        Write-Host "Bo qua KV (co the gan thu cong sau)." -ForegroundColor Yellow
    }
}

Write-Host "=== 3. Deploy Worker len Cloudflare (tao service & lay link .workers.dev) ===" -ForegroundColor Cyan
$deployRes = Invoke-Wrangler -CmdArgs @("deploy")
if ($deployRes.Code -ne 0) {
    throw "Deploy Worker that bai — kiem tra thong bao o tren."
}
$workerUrl = "https://locket-ai-gateway.<ten>.workers.dev"
if ($deployRes.Output -match "(https://[a-zA-Z0-9._-]+\.workers\.dev)") {
    $workerUrl = $Matches[1]
}

Write-Host "=== 4. Tao secret ngau nhien va day len Worker ===" -ForegroundColor Cyan
$rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
function New-HexSecret {
    $bytes = New-Object byte[] 24
    $rng.GetBytes($bytes)
    return ([System.BitConverter]::ToString($bytes)).Replace("-", "").ToLowerInvariant()
}
$sharedToken = New-HexSecret
$adminToken = New-HexSecret

$s1 = Invoke-Wrangler -CmdArgs @("secret", "put", "AI_SHARED_TOKEN") -StdinValue $sharedToken
if ($s1.Code -ne 0) { throw "Khong dat duoc AI_SHARED_TOKEN" }
$s2 = Invoke-Wrangler -CmdArgs @("secret", "put", "AI_ADMIN_TOKEN") -StdinValue $adminToken
if ($s2.Code -ne 0) { throw "Khong dat duoc AI_ADMIN_TOKEN" }

Write-Host ""
Write-Host "=== HOAN TAT! Copy dung 4 dong nay dan vao Render Environment (hoac config.local.php): ===" -ForegroundColor Green
Write-Host "LOCKET_AI_WORKER_URL=$workerUrl"
Write-Host "LOCKET_AI_SHARED_TOKEN=$sharedToken"
Write-Host "LOCKET_AI_ADMIN_TOKEN=$adminToken"
Write-Host "LOCKET_AI_DAILY_LIMIT=15"
