$ErrorActionPreference='Continue'
$log='H:\New RuiHub\server\tunnel.log'
for($i=1;$i -le 8;$i++){
  if(Test-Path $log){ Remove-Item $log -Force -ErrorAction SilentlyContinue }
  Start-Process 'H:\New RuiHub\tools\cloudflared.exe' -ArgumentList 'tunnel','--url','http://127.0.0.1:8080','--no-autoupdate' -RedirectStandardOutput $log -RedirectStandardError 'H:\New RuiHub\server\tunnel.err.log' -WindowStyle Hidden
  Start-Sleep -Seconds 18
  $u = (Get-Content $log -ErrorAction SilentlyContinue | Select-String -Pattern 'https://[a-z0-9-]+\.trycloudflare\.com' | Select-Object -First 1)
  if($u){ "SUCCESS $u"; break }
  $err=(Get-Content 'H:\New RuiHub\server\tunnel.err.log' -ErrorAction SilentlyContinue | Select-Object -Last 1)
  "attempt $i failed: $err"
  Get-CimInstance Win32_Process -Filter "Name='cloudflared.exe'" | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
  Start-Sleep -Seconds 25
}
