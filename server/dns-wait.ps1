$ErrorActionPreference = 'Continue'
# 等待 DNSHE 把 instand.us.ci 委派出来；一旦 CNAME/TXT 可解析，就自动连上自定义域名隧道
$deadline = (Get-Date).AddHours(3)
while((Get-Date) -lt $deadline){
  $ok = $false
  try{
    $c = Resolve-DnsName -Name 'instand.us.ci' -Type CNAME -Server 1.1.1.1 -ErrorAction Stop | Where-Object { $_.Type -eq 'CNAME' }
    $t = Resolve-DnsName -Name '_serveo-authkey.instand.us.ci' -Type TXT -Server 1.1.1.1 -ErrorAction Stop | Where-Object { $_.Type -eq 'TXT' }
    if($c -and $t){ $ok = $true }
  }catch{ $ok = $false }
  if($ok){
    Write-Output ("[{0}] DNS OK -> 建立自定义域名隧道" -f (Get-Date -Format 'HH:mm:ss'))
    # 停掉旧看门狗，改由主看门狗接管（它已优先尝试自定义域名）
    Get-CimInstance Win32_Process -Filter "Name='ssh.exe'" | Where-Object { $_.CommandLine -like '*serveo.net*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
    Start-Sleep -Seconds 2
    $out = 'H:\New RuiHub\server\logs\sv-cust-ready.out.log'
    Start-Process -FilePath 'cmd.exe' -ArgumentList '/c',('ssh -i "H:\New RuiHub\server\ssh\id_ed25519" -T -o StrictHostKeyChecking=no -o ServerAliveInterval=30 -o ServerAliveCountMax=3 -o ExitOnForwardFailure=yes -R instand.us.ci:80:127.0.0.1:8080 serveo.net > "' + $out + '" 2>&1') -WindowStyle Hidden
    Start-Sleep -Seconds 25
    $txt = Get-Content $out -Raw -ErrorAction SilentlyContinue
    Write-Output ("[{0}] {1}" -f (Get-Date -Format 'HH:mm:ss'), ($txt -replace '\s+',' ').Trim())
    try{
      $a = Invoke-WebRequest -Uri 'https://instand.us.ci/api/site/config' -UseBasicParsing -TimeoutSec 25 -ErrorAction Stop
      Write-Output ("[{0}] CUSTOM DOMAIN LIVE: {1}" -f (Get-Date -Format 'HH:mm:ss'), $a.StatusCode)
      Set-Content -Path 'H:\New RuiHub\server\backend-url.txt' -Value 'https://instand.us.ci' -Encoding UTF8
    }catch{
      Write-Output ("[{0}] 隧道已起但域名未通，等看门狗重试" -f (Get-Date -Format 'HH:mm:ss'))
    }
    break
  }
  Start-Sleep -Seconds 45
}
