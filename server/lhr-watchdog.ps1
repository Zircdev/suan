$ErrorActionPreference = 'Continue'
$root = 'H:\New RuiHub'
$server = Join-Path $root 'server'
$logDir = Join-Path $server 'logs'
if(-not (Test-Path $logDir)){ New-Item -ItemType Directory -Path $logDir | Out-Null }
$cfg = Join-Path $server 'backend-url.txt'
$candFile = Join-Path $server 'backend-candidates.txt'
$apiBase = Join-Path $root 'deploy_static\js\api-base.js'
$pat = 'https://[a-z0-9]+\.app\.lhr\.life'
$log = Join-Path $logDir 'lhr.out.log'
$errLog = Join-Path $logDir 'lhr.err.log'

function Write-Candidates([string]$url){
  $list = @()
  if(Test-Path $candFile){ $list = @(Get-Content $candFile -ErrorAction SilentlyContinue | Where-Object { $_ -and $_ -ne $url }) }
  $all = @($url) + $list
  $all = @($all | Select-Object -Unique | Select-Object -First 5)
  Set-Content -Path $candFile -Value $all -Encoding UTF8
  Set-Content -Path $cfg -Value $url -Encoding UTF8
  $quoted = @()
  foreach($u in $all){ $quoted += ("  '" + $u + "'") }
  $js = @()
  $js += '// backend endpoints (auto-updated by watchdog)'
  $js += 'window.__API_CANDIDATES__ = ['
  $js += ($quoted -join ',')
  $js += '];'
  $js += 'window.__API_BASE__ = window.__API_CANDIDATES__[0];'
  Set-Content -Path $apiBase -Value ($js -join "`n") -Encoding UTF8
}

function Ensure-Backend(){
  $n = @(Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -like '*server.js*' })
  if($n.Count -eq 0){
    Start-Process node -ArgumentList '--max-old-space-size=16','--max-semi-space-size=1','--expose-gc','server.js' -WorkingDirectory $server -RedirectStandardOutput (Join-Path $logDir 'server.out.log') -RedirectStandardError (Join-Path $logDir 'server.err.log') -WindowStyle Hidden
    Write-Output ("[{0}] backend restarted" -f (Get-Date -Format 'HH:mm:ss'))
    Start-Sleep -Seconds 4
  }
}

while($true){
  Ensure-Backend
  $ssh = @(Get-CimInstance Win32_Process -Filter "Name='ssh.exe'" | Where-Object { $_.CommandLine -like '*localhost.run*' })
  if($ssh.Count -eq 0){
    Start-Process cmd.exe -ArgumentList '/c',('ssh -T -o StrictHostKeyChecking=no -o ServerAliveInterval=30 -o ServerAliveCountMax=3 -R 80:127.0.0.1:8080 nokey@localhost.run > "' + $log + '" 2> "' + $errLog + '"') -WindowStyle Hidden
    Start-Sleep -Seconds 20
    $m = Select-String -Path $log -Pattern $pat -ErrorAction SilentlyContinue | Select-Object -First 1
    if($m){
      $url = ([regex]::Match($m.Line, $pat)).Value
      Write-Candidates $url
      Write-Output ("[{0}] tunnel up {1}" -f (Get-Date -Format 'HH:mm:ss'), $url)
    }
  }
  Start-Sleep -Seconds 15
}
