$ErrorActionPreference = 'Continue'
$root = 'H:\New RuiHub'
$server = Join-Path $root 'server'
$logDir = Join-Path $server 'logs'
if(-not (Test-Path $logDir)){ New-Item -ItemType Directory -Path $logDir | Out-Null }
Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -like '*server.js*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
Get-CimInstance Win32_Process -Filter "Name='ssh.exe'" | Where-Object { $_.CommandLine -like '*serveo.net*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
Start-Sleep -Seconds 1
Start-Process node -ArgumentList '--max-old-space-size=16','--max-semi-space-size=1','--expose-gc','server.js' -WorkingDirectory $server -RedirectStandardOutput (Join-Path $logDir 'server.out.log') -RedirectStandardError (Join-Path $logDir 'server.err.log') -WindowStyle Hidden
Start-Sleep -Seconds 3
$cfg = Join-Path $server 'backend-url.txt'
$pat = 'https://[a-z0-9.-]+serveousercontent\.com'
for($i=1;$i -le 10;$i++){
  $log = Join-Path $logDir 'tunnel.log'
  if(Test-Path $log){ Remove-Item $log -Force -ErrorAction SilentlyContinue }
  Start-Process ssh -ArgumentList '-o','StrictHostKeyChecking=no','-o','ServerAliveInterval=30','-o','ExitOnForwardFailure=yes','-R','80:127.0.0.1:8080','serveo.net' -RedirectStandardOutput $log -RedirectStandardError (Join-Path $logDir 'tunnel.err.log') -WindowStyle Hidden
  Start-Sleep -Seconds 10
  $m = Select-String -Path $log -Pattern $pat -ErrorAction SilentlyContinue | Select-Object -First 1
  if($m){
    $url = ([regex]::Match($m.Line, $pat)).Value
    Set-Content -Path $cfg -Value $url -Encoding UTF8
    $ab = Join-Path $root 'deploy_static\js\api-base.js'
    if(Test-Path $ab){
      Set-Content -Path $ab -Value ("// ---------- 后端地址 ----------`nwindow.__API_BASE__ = '$url';`n") -Encoding UTF8
    }
    Write-Output "TUNNEL_OK $url"
    break
  }
  Get-CimInstance Win32_Process -Filter "Name='ssh.exe'" | Where-Object { $_.CommandLine -like '*serveo.net*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
  Start-Sleep -Seconds 6
}