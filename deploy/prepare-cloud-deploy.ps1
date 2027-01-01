# 一键准备 Instand 云端部署包
# 作用：把后端代码 + 现有数据打包成可直接上传到云函数的目录
# 用法：pwsh -File deploy/prepare-cloud-deploy.ps1
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$out = Join-Path $root 'deploy\bundle'
if(Test-Path $out){ Remove-Item $out -Recurse -Force }
New-Item -ItemType Directory -Path $out | Out-Null
New-Item -ItemType Directory -Path (Join-Path $out 'server') | Out-Null
New-Item -ItemType Directory -Path (Join-Path $out 'edgeone-function') | Out-Null

# 1) 后端代码（零依赖）
Copy-Item (Join-Path $root 'server\server.js') (Join-Path $out 'server\server.js')
Copy-Item (Join-Path $root 'server\finance-module.js') (Join-Path $out 'server\finance-module.js')

# 2) 云函数入口
Copy-Item (Join-Path $root 'deploy\edgeone-function\index.js') (Join-Path $out 'edgeone-function\index.js')
Copy-Item (Join-Path $root 'deploy\package.json') (Join-Path $out 'package.json')

# 3) 数据（首次迁移用；云端跑起来后数据会写入云存储，届时此目录可不带）
$dataDir = Join-Path $out 'server'
Get-ChildItem (Join-Path $root 'server\*.json') -ErrorAction SilentlyContinue | ForEach-Object {
  Copy-Item $_.FullName (Join-Path $dataDir $_.Name)
}
if(Test-Path (Join-Path $root 'server\uploads')){
  Copy-Item (Join-Path $root 'server\uploads') (Join-Path $dataDir 'uploads') -Recurse -ErrorAction SilentlyContinue
}

# 4) 说明
Copy-Item (Join-Path $root 'deploy\README.md') (Join-Path $out 'README.md')

Write-Host ('部署包已生成: ' + $out)
Write-Host '上传该目录到云函数平台，设置环境变量 DATA_DIR 指向持久化存储'
Get-ChildItem $out | Select-Object Name, Length
