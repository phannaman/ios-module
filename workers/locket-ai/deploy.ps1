$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

Write-Host "=== 1. Kiem tra dang nhap Cloudflare Wrangler ===" -ForegroundColor Cyan
npx -y wrangler whoami 2>$null | Out-Null
if ($LASTEXITCODE -ne 0) {
    Write-Host "Chua dang nhap Cloudflare — dang mo trinh duyet de bam Allow..." -ForegroundColor Yellow
    npx -y wrangler login
    if ($LASTEXITCODE -ne 0) { throw "Dang nhap Cloudflare that bai." }
}

Write-Host "=== 2. Khoi tao KV LOCKET_KV (tu dong bo qua neu da co) ===" -ForegroundColor Cyan
$toml = Get-Content -LiteralPath "wrangler.toml" -Raw -Encoding UTF8
if ($toml -notmatch "LOCKET_KV") {
    $kvOut = npx -y wrangler kv namespace create LOCKET_KV 2>&1 | Out-String
    Write-Host $kvOut
    if ($kvOut -match 'id\s*=\s*"([a-f0-9]+)"') {
        $kvId = $Matches[1]
        $kvBlock = "`r`n[[kv_namespaces]]`r`nbinding = `"LOCKET_KV`"`r`nid = `"$kvId`"`r`n"
        [System.IO.File]::WriteAllText((Join-Path $PSScriptRoot "wrangler.toml"), ($toml.TrimEnd() + "`r`n" + $kvBlock), (New-Object System.Text.UTF8Encoding($false)))
        Write-Host "Da gan KV namespace id: $kvId" -ForegroundColor Green
    } else {
        Write-Host "Bo qua KV (co the gan thu cong sau)." -ForegroundColor Yellow
    }
}

Write-Host "=== 3. Deploy Worker len Cloudflare (tao service & lay link .workers.dev) ===" -ForegroundColor Cyan
$deployLines = @()
npx -y wrangler deploy 2>&1 | ForEach-Object {
    $deployLines += $_
    Write-Host $_
}
if ($LASTEXITCODE -ne 0) { throw "Deploy Worker that bai — kiem tra thong bao o tren." }
$deployOut = $deployLines -join "`n"
$workerUrl = "https://locket-ai-gateway.<ten>.workers.dev"
if ($deployOut -match "(https://[a-zA-Z0-9._-]+\.workers\.dev)") {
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

$sharedToken | npx -y wrangler secret put AI_SHARED_TOKEN
if ($LASTEXITCODE -ne 0) { throw "Khong dat duoc AI_SHARED_TOKEN" }
$adminToken | npx -y wrangler secret put AI_ADMIN_TOKEN
if ($LASTEXITCODE -ne 0) { throw "Khong dat duoc AI_ADMIN_TOKEN" }

Write-Host ""
Write-Host "=== HOAN TAT! Copy dung 4 dong nay dan vao Render Environment (hoac config.local.php): ===" -ForegroundColor Green
Write-Host "LOCKET_AI_WORKER_URL=$workerUrl"
Write-Host "LOCKET_AI_SHARED_TOKEN=$sharedToken"
Write-Host "LOCKET_AI_ADMIN_TOKEN=$adminToken"
Write-Host "LOCKET_AI_DAILY_LIMIT=15"
