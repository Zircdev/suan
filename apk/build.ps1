$ErrorActionPreference = 'Stop'
$sdk = 'H:\New RuiHub\server\android-sdk'
$bt  = Join-Path $sdk 'android-14'
$base = 'H:\New RuiHub\apk'
$build = Join-Path $base 'build'
Get-ChildItem (Join-Path $build 'classes') -Recurse -Filter *.class -ErrorAction SilentlyContinue | ForEach-Object { [System.IO.File]::Delete($_.FullName) }
New-Item -ItemType Directory -Path $build -Force | Out-Null
New-Item -ItemType Directory -Path (Join-Path $build 'gen') -Force | Out-Null
New-Item -ItemType Directory -Path (Join-Path $build 'classes') -Force | Out-Null
New-Item -ItemType Directory -Path (Join-Path $build 'dex') -Force | Out-Null
New-Item -ItemType Directory -Path (Join-Path $build 'assets') -Force | Out-Null

$androidJar = Join-Path $sdk 'android-34\android.jar'
if(-not (Test-Path $androidJar)){ throw 'android.jar missing' }

# 1) 编译资源
$aapt2 = Join-Path $bt 'aapt2.exe'
& $aapt2 compile --dir (Join-Path $base 'res') -o (Join-Path $build 'res.zip')
if($LASTEXITCODE -ne 0){ throw 'aapt2 compile failed' }

# 2) 链接资源 + assets
& $aapt2 link -o (Join-Path $build 'base.apk') -I $androidJar --manifest (Join-Path $base 'AndroidManifest.xml') -A (Join-Path $build 'assets') --java (Join-Path $build 'gen') --min-sdk-version 24 --target-sdk-version 34 (Join-Path $build 'res.zip')
if($LASTEXITCODE -ne 0){ throw 'aapt2 link failed' }

# 3) 编译 Java
$javac = (Get-Command javac).Source
& $javac --release 11 -classpath $androidJar -d (Join-Path $build 'classes') (Join-Path $base 'src\com\instand\app\MainActivity.java')
if($LASTEXITCODE -ne 0){ throw 'javac failed' }

# 4) d8 -> dex
$classFiles = @(Get-ChildItem (Join-Path $build 'classes') -Recurse -Filter *.class | ForEach-Object { $_.FullName })
& (Join-Path $bt 'd8.bat') --lib $androidJar --min-api 24 --output (Join-Path $build 'dex') $classFiles
if($LASTEXITCODE -ne 0){ throw 'd8 failed' }

# 5) 把 dex 塞进 apk
$apk = Join-Path $build 'base.apk'
Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip = [System.IO.Compression.ZipFile]::Open($apk, 'Update')
$dex = Join-Path $build 'dex\classes.dex'
$entry = $zip.CreateEntry('classes.dex')
$st = $entry.Open()
$bytes = [System.IO.File]::ReadAllBytes($dex)
$st.Write($bytes, 0, $bytes.Length)
$st.Close()
$zip.Dispose()
Write-Output 'APK_BODY_OK'
