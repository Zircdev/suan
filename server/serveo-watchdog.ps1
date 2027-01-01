$ErrorActionPreference = 'Continue'
$root = 'H:\New RuiHub'
$server = Join-Path $root 'server'
$logDir = Join-Path $server 'logs'
$cfg = Join-Path $server 'backend-url.txt'
$candFile = Join-Path $server 'backend-candidates.txt'
$apiBase = Join-Path $root 'deploy_static\js\api-base.js'
$keyFile = Join-Path $server 'ssh\id_ed25519'
# 自定义域名（DNSHE CNAME -> serveo.net + TXT _serveo-authkey 验证）
$DOMAIN = 'instand.us.ci'
$SUBDOMAIN = 'instand'
$FALLBACK_URL = 'https://instand.serveousercontent.com'
if(-not (Test-Path $logDir)){ New-Item -ItemType Directory -Path $logDir | Out-Null }
$stamp = (Get-Date -Format 'yyyyMMdd')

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
    Start-Sleep -Seconds 6
  }
}

function Test-Url([string]$url){
  try{
    $r = Invoke-WebRequest -Uri ($url + '/api/site/config') -UseBasicParsing -TimeoutSec 20 -ErrorAction Stop
    return ($r.StatusCode -eq 200)
  }catch{ return $false }
}

function Start-Tunnel([string]$spec, [string]$tag){
  Get-CimInstance Win32_Process -Filter "Name='ssh.exe'" | Where-Object { $_.CommandLine -like '*serveo.net*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
  Start-Sleep -Seconds 2
  $out = Join-Path $logDir ('sv-' + $tag + '-' + $stamp + '.out.log')
  $err = Join-Path $logDir ('sv-' + $tag + '-' + $stamp + '.err.log')
  Start-Process -FilePath 'cmd.exe' -ArgumentList '/c',('ssh -i "' + $keyFile + '" -T -o StrictHostKeyChecking=no -o ServerAliveInterval=30 -o ServerAliveCountMax=3 -o ExitOnForwardFailure=yes -R ' + $spec + ' serveo.net > "' + $out + '" 2>&1') -WindowStyle Hidden
  Start-Sleep -Seconds 22
  $m = Select-String -Path $out -Pattern 'https://[a-zA-Z0-9\.\-]+' -ErrorAction SilentlyContinue | Select-Object -First 1
  $e = Get-Content $out -Raw -ErrorAction SilentlyContinue
  if($e -match 'Error'){ Write-Output ("[{0}] {1} failed: {2}" -f (Get-Date -Format 'HH:mm:ss'), $tag, ($e -replace '\s+',' ').Trim()); return '' }
  if(-not $m){ Write-Output ("[{0}] {1} no url" -f (Get-Date -Format 'HH:mm:ss'), $tag); return '' }
  return ([regex]::Match($m.Line, 'https://[a-zA-Z0-9\.\-]+')).Value
}

while($true){
  Ensure-Backend
  # 1) 优先：自定义域名
  if(Test-Url ('https://' + $DOMAIN)){
    Write-Candidates ('https://' + $DOMAIN)
    Start-Sleep -Seconds 15
    continue
  }
  # 2) 自定义域名隧道是否已建立（DNS 生效后 Serveo 会给自有域名的 https 提示）
  $cur = ''
  if(Test-Path $cfg){ $cur = (Get-Content $cfg -ErrorAction SilentlyContinue | Select-Object -First 1) }
  if($cur -and ($cur -ne ('https://' + $DOMAIN)) -and (Test-Url $cur)){
    Start-Sleep -Seconds 15
    continue
  }
  # 3) 重连：先试自定义域名，再回退固定子域
  Write-Output ("[{0}] reconnecting (custom='{1}')" -f (Get-Date -Format 'HH:mm:ss'), $DOMAIN)
  $u = Start-Tunnel ($SUBDOMAIN + '.' + $DOMAIN + ':80:127.0.0.1:8080') 'custom'
  if($u -and (Test-Url $u)){
    Write-Candidates $u
    Write-Output ("[{0}] custom tunnel up {1}" -f (Get-Date -Format 'HH:mm:ss'), $u)
  } else {
    $u2 = Start-Tunnel 'instand:80:127.0.0.1:8080' 'fixed'
    if($u2 -and (Test-Url $u2)){
      Write-Candidates $u2
      Write-Output ("[{0}] fallback tunnel up {1}" -f (Get-Date -Format 'HH:mm:ss'), $u2)
    }
  }
  Start-Sleep -Seconds 8
}
