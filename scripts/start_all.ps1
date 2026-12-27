<#
.SYNOPSIS
  Bat / dung / kiem tra 5 service cua he thong UTM bang 1 lenh.

.DESCRIPTION
  Cong  Dich vu
  8080  Khoi 1 - SkyPermit (Spring Boot, utm-ops-mvp)
  8001  Khoi 2 - Mo phong PX4 (utm-simulation)
  8000  Khoi 4 - Backend (utm-3d)
  3000  Khoi 4 - Frontend 3D (utm-3d, Vite)
  8002  Khoi 5 - Chien thuat (utm-tactical)

  Cau truc thu muc mong doi (cung cap):
    <ROOT>\utm-ops-mvp   (nhanh main)
    <ROOT>\utm-simulation (nhanh simulation)
    <ROOT>\utm-3d        (nhanh 3D)
    <ROOT>\utm-tactical  (nhanh tactical)  <- script nay nam o day\scripts

  Token UTM_MONITORING_TOKEN duoc doc tu utm-ops-mvp\application-local.properties
  (khoa utm.integration.monitoring-token) de Khoi 1 va Khoi 4 dung CHUNG 1 token.

.EXAMPLE
  .\start_all.ps1            # bat tat ca (bo qua service dang chay)
  .\start_all.ps1 -Status    # chi xem service nao dang chay
  .\start_all.ps1 -Stop      # tat ca 5 service
  .\start_all.ps1 -Restart   # tat roi bat lai
  .\start_all.ps1 -Root D:\NCKH\UTM
#>
[CmdletBinding()]
param(
    [string]$Root = "",
    [switch]$Stop,
    [switch]$Status,
    [switch]$Restart,
    [switch]$Rebuild,        # ep build lai jar Khoi 1
    [int]$TimeoutSec = 90
)

$ErrorActionPreference = "Stop"

# ---------------------------------------------------------------- Duong dan
if (-not $Root) {
    $Root = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
}
$Dir1 = Join-Path $Root "utm-ops-mvp"
$Dir2 = Join-Path $Root "utm-simulation"
$Dir4 = Join-Path $Root "utm-3d"
$Dir5 = Join-Path $Root "utm-tactical"
$LogDir = Join-Path $Root "logs"

$Services = @(
    @{ Name = "Khoi 1 - SkyPermit";      Port = 8080 },
    @{ Name = "Khoi 2 - PX4 Simulator";  Port = 8001 },
    @{ Name = "Khoi 3 - Strategic 4D";   Port = 8003 },
    @{ Name = "Khoi 4 - Backend";        Port = 8000 },
    @{ Name = "Khoi 4 - Frontend 3D";    Port = 3000 },
    @{ Name = "Khoi 5 - Tactical";       Port = 8002 }
)

# ---------------------------------------------------------------- Ham tien ich
function Test-PortListening([int]$Port) {
    return [bool](Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue)
}

function Wait-Port([int]$Port, [int]$Seconds) {
    $deadline = (Get-Date).AddSeconds($Seconds)
    while ((Get-Date) -lt $deadline) {
        if (Test-PortListening $Port) { return $true }
        Start-Sleep -Milliseconds 700
    }
    return $false
}

function Show-Status {
    Write-Host ""
    Write-Host "TRANG THAI 5 SERVICE" -ForegroundColor Cyan
    foreach ($s in $Services) {
        $up = Test-PortListening $s.Port
        $mark = if ($up) { "[ DANG CHAY ]" } else { "[   TAT     ]" }
        $color = if ($up) { "Green" } else { "DarkGray" }
        Write-Host ("  {0} :{1,-5} {2}" -f $mark, $s.Port, $s.Name) -ForegroundColor $color
    }
    Write-Host ""
}

function Stop-All {
    Write-Host "Dang tat 5 service..." -ForegroundColor Yellow
    foreach ($s in $Services) {
        $conns = Get-NetTCPConnection -LocalPort $s.Port -State Listen -ErrorAction SilentlyContinue
        foreach ($c in $conns) {
            try {
                Stop-Process -Id $c.OwningProcess -Force -ErrorAction Stop
                Write-Host ("  da tat :{0} (PID {1})" -f $s.Port, $c.OwningProcess)
            } catch {
                Write-Host ("  khong tat duoc :{0} - {1}" -f $s.Port, $_.Exception.Message) -ForegroundColor Red
            }
        }
    }
    Start-Sleep -Seconds 2
}

function Get-LocalProperty([string]$Key) {
    $file = Join-Path $Dir1 "application-local.properties"
    if (-not (Test-Path $file)) { return $null }
    $line = Get-Content $file | Where-Object { $_ -match ("^\s*" + [regex]::Escape($Key) + "\s*=") } | Select-Object -First 1
    if (-not $line) { return $null }
    return ($line -split "=", 2)[1].Trim()
}

function Resolve-Python {
    $venv = Join-Path $Dir2 ".venv\Scripts\python.exe"
    if (Test-Path $venv) { return $venv }
    $cmd = Get-Command python -ErrorAction SilentlyContinue
    if ($cmd) { return $cmd.Source }
    throw "Khong tim thay Python. Tao venv: cd utm-simulation; python -m venv .venv; .venv\Scripts\pip install -r requirements.txt"
}

function Start-Service-Process([string]$Tag, [string]$File, [string]$ProcArgs, [string]$WorkDir) {
    New-Item -ItemType Directory -Force -Path $LogDir | Out-Null
    $out = Join-Path $LogDir "$Tag.out.log"
    $err = Join-Path $LogDir "$Tag.err.log"
    $p = @{
        FilePath               = $File
        WorkingDirectory       = $WorkDir
        WindowStyle            = "Hidden"
        RedirectStandardOutput = $out
        RedirectStandardError  = $err
        PassThru               = $true
    }
    if ($ProcArgs) { $p.ArgumentList = $ProcArgs }
    return Start-Process @p
}

# ---------------------------------------------------------------- Che do phu
if ($Status) { Show-Status; return }
if ($Stop)   { Stop-All; Show-Status; return }
if ($Restart) { Stop-All }

# ---------------------------------------------------------------- Kiem tra
foreach ($d in @($Dir1, $Dir2, $Dir4, $Dir5)) {
    if (-not (Test-Path $d)) { throw "Thieu thu muc: $d  (dung -Root de chi dung thu muc goc)" }
}

$Python = Resolve-Python

# Token chung Khoi 1 <-> Khoi 4
$Token = Get-LocalProperty "utm.integration.monitoring-token"
if (-not $Token) { $Token = $env:UTM_MONITORING_TOKEN }
if (-not $Token) {
    Write-Host "CANH BAO: khong tim thay utm.integration.monitoring-token trong application-local.properties" -ForegroundColor Yellow
    Write-Host "          Khoi 4 se tra loi 503 khi Khoi 1 gui ke hoach bay. Hay them token vao file do." -ForegroundColor Yellow
} else {
    $env:UTM_MONITORING_TOKEN = $Token
}

# JAVA_HOME (verify real JDK with javac.exe, avoid Oracle javapath shim)
if (-not $env:JAVA_HOME -or -not (Test-Path (Join-Path $env:JAVA_HOME "bin\javac.exe"))) {
    $jdkRoots = @(
        (Join-Path $env:USERPROFILE ".jdks"),
        "C:\Program Files\Java",
        "C:\Program Files\Eclipse Adoptium",
        "C:\Program Files\Microsoft",
        "C:\Program Files\Zulu"
    ) | Where-Object { Test-Path $_ }
    $javac = $jdkRoots | ForEach-Object {
        Get-ChildItem -Path $_ -Filter "javac.exe" -Recurse -ErrorAction SilentlyContinue
    } | Sort-Object FullName -Descending | Select-Object -First 1
    if ($javac) {
        $env:JAVA_HOME = Split-Path (Split-Path $javac.FullName -Parent) -Parent
        $env:PATH = (Join-Path $env:JAVA_HOME "bin") + ";" + $env:PATH
    } else {
        $java = Get-Command java -ErrorAction SilentlyContinue
        if (-not $java) { throw "Khong tim thay Java (can JDK 21+)." }
        $env:JAVA_HOME = Split-Path (Split-Path $java.Source)
    }
}

Write-Host ""
Write-Host "KHOI DONG HE THONG UTM  (root: $Root)" -ForegroundColor Cyan
Write-Host ""

# ---------------------------------------------------------------- Khoi 1 (8080)
if (Test-PortListening 8080) {
    Write-Host "[8080] Khoi 1 dang chay - bo qua" -ForegroundColor DarkGray
} else {
    $jar = Join-Path $Dir1 "target\utm-flight-registration-0.1.0.jar"
    if ($Rebuild -or -not (Test-Path $jar)) {
        Write-Host "[8080] Build jar Khoi 1 (mvnw clean package -DskipTests)..." -ForegroundColor Yellow
        Push-Location $Dir1
        try {
            & .\mvnw.cmd clean package -DskipTests
            if ($LASTEXITCODE -ne 0) { throw "Build Khoi 1 that bai (ma $LASTEXITCODE)" }
        } finally { Pop-Location }
    }
    Write-Host "[8080] Khoi 1 SkyPermit..." -ForegroundColor Yellow
    $a = "-jar `"$jar`" --spring.config.additional-location=file:./application-local.properties"
    $null = Start-Service-Process "khoi1" "java" $a $Dir1
}

# ---------------------------------------------------------------- Khoi 2 (8001)
if (Test-PortListening 8001) {
    Write-Host "[8001] Khoi 2 dang chay - bo qua" -ForegroundColor DarkGray
} else {
    Write-Host "[8001] Khoi 2 PX4 Simulator..." -ForegroundColor Yellow
    $null = Start-Service-Process "khoi2" $Python "-m uvicorn khoi2_px4_simulator.main:app --host 127.0.0.1 --port 8001" $Dir2
}

# ---------------------------------------------------------------- Khoi 3 (8003)
if (Test-PortListening 8003) {
    Write-Host "[8003] Khoi 3 Strategic 4D dang chay - bo qua" -ForegroundColor DarkGray
} else {
    Write-Host "[8003] Khoi 3 Strategic 4D..." -ForegroundColor Yellow
    $null = Start-Service-Process "khoi3" $Python "-m uvicorn strategic.main:app --host 127.0.0.1 --port 8003" $Dir5
}

# ---------------------------------------------------------------- Khoi 4 backend (8000)
if (Test-PortListening 8000) {
    Write-Host "[8000] Khoi 4 backend dang chay - bo qua" -ForegroundColor DarkGray
} else {
    Write-Host "[8000] Khoi 4 Backend..." -ForegroundColor Yellow
    $null = Start-Service-Process "khoi4-backend" $Python "-m uvicorn backend.app.main:app --host 127.0.0.1 --port 8000" $Dir4
}

# ---------------------------------------------------------------- Khoi 4 frontend (3000)
if (Test-PortListening 3000) {
    Write-Host "[3000] Khoi 4 frontend dang chay - bo qua" -ForegroundColor DarkGray
} else {
    if (-not (Test-Path (Join-Path $Dir4 "node_modules"))) {
        Write-Host "[3000] Chua co node_modules -> npm install..." -ForegroundColor Yellow
        Push-Location $Dir4
        try { & npm.cmd install; if ($LASTEXITCODE -ne 0) { throw "npm install that bai" } } finally { Pop-Location }
    }
    Write-Host "[3000] Khoi 4 Frontend 3D..." -ForegroundColor Yellow
    $null = Start-Service-Process "khoi4-frontend" "npm.cmd" "run dev -- --host 127.0.0.1 --port 3000" $Dir4
}

# ---------------------------------------------------------------- Khoi 5 (8002)
if (Test-PortListening 8002) {
    Write-Host "[8002] Khoi 5 dang chay - bo qua" -ForegroundColor DarkGray
} else {
    Write-Host "[8002] Khoi 5 Tactical..." -ForegroundColor Yellow
    $env:TACTICAL_EXECUTION_MODE = "http"
    $env:TACTICAL_KHOI2_COMMANDS_URL = "http://127.0.0.1:8001/api/commands"
    $null = Start-Service-Process "khoi5" $Python "-m uvicorn app.main:app --host 127.0.0.1 --port 8002" $Dir5
}

# ---------------------------------------------------------------- Cho san sang
Write-Host ""
Write-Host "Dang cho cac service san sang (toi da $TimeoutSec giay)..." -ForegroundColor Cyan
$failed = @()
foreach ($s in $Services) {
    if (Wait-Port $s.Port $TimeoutSec) {
        Write-Host ("  OK   :{0,-5} {1}" -f $s.Port, $s.Name) -ForegroundColor Green
    } else {
        Write-Host ("  LOI  :{0,-5} {1}  -> xem log: {2}" -f $s.Port, $s.Name, $LogDir) -ForegroundColor Red
        $failed += $s
    }
}

Write-Host ""
if ($failed.Count -eq 0) {
    Write-Host "TAT CA 5 SERVICE DA SAN SANG" -ForegroundColor Green
    Write-Host "  Khoi 1  Dang ky/Duyet bay : http://127.0.0.1:8080"
    Write-Host "  Khoi 2  Mo phong PX4 3D   : http://127.0.0.1:8001"
    Write-Host "  Khoi 4  Giam sat 3D       : http://127.0.0.1:3000"
    Write-Host "  Khoi 5  Chien thuat (UI)  : http://127.0.0.1:8002/monitor"
    Write-Host "  Khoi 5  Chien thuat (API) : http://127.0.0.1:8002/docs"
    Write-Host "  Log: $LogDir   |   Tat: .\start_all.ps1 -Stop"
} else {
    Write-Host ("CO {0} SERVICE KHONG LEN. Xem file *.err.log trong {1}" -f $failed.Count, $LogDir) -ForegroundColor Red
    exit 1
}
