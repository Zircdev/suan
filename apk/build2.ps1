$ErrorActionPreference = 'Stop'
$sdk = 'H:\New RuiHub\server\android-sdk'
$bt  = Join-Path $sdk 'android-14'
$base = 'H:\New RuiHub\apk'
$build = Join-Path $base 'build'
$androidJar = Join-Path $sdk 'android-34\android.jar'
$out = 'H:\New RuiHub\Instand.apk'

# 1) 资源编译
& (Join-Path $bt 'aapt2.exe') compile --dir (Join-Path $base 'res') -o (Join-Path $build 'res.zip')
if($LASTEXITCODE -ne 0){ throw 'aapt2 compile failed' }

# 2) 链接（含 assets 资源）
& (Join-Path $bt 'aapt2.exe') link -o (Join-Path $build 'base.apk') -I $androidJar --manifest (Join-Path $base 'AndroidManifest.xml') -A (Join-Path $build 'assets') --java (Join-Path $build 'gen') --min-sdk-version 24 --target-sdk-version 34 (Join-Path $build 'res.zip')
if($LASTEXITCODE -ne 0){ throw 'aapt2 link failed' }

# 3) 编译 Java
$javac = (Get-Command javac).Source
Get-ChildItem (Join-Path $build 'classes') -Recurse -Filter *.class -ErrorAction SilentlyContinue | ForEach-Object { [System.IO.File]::Delete($_.FullName) }
& $javac --release 11 -classpath $androidJar -d (Join-Path $build 'classes') (Join-Path $base 'src\com\instand\app\MainActivity.java')
if($LASTEXITCODE -ne 0){ throw 'javac failed' }

# 4) dex
$classFiles = @(Get-ChildItem (Join-Path $build 'classes') -Recurse -Filter *.class | ForEach-Object { $_.FullName })
& (Join-Path $bt 'd8.bat') --lib $androidJar --min-api 24 --output (Join-Path $build 'dex') $classFiles
if($LASTEXITCODE -ne 0){ throw 'd8 failed' }

# 5) 注入 dex
Add-Type -AssemblyName System.IO.Compression.FileSystem
$apk = Join-Path $build 'base.apk'
$zip = [System.IO.Compression.ZipFile]::Open($apk, 'Update')
$entry = $zip.CreateEntry('classes.dex')
$st = $entry.Open()
$bytes = [System.IO.File]::ReadAllBytes((Join-Path $build 'dex\classes.dex'))
$st.Write($bytes, 0, $bytes.Length)
$st.Close()
$zip.Dispose()

# 6) zipalign
& (Join-Path $bt 'zipalign.exe') -f -p 4 $apk (Join-Path $build 'aligned.apk')
if($LASTEXITCODE -ne 0){ throw 'zipalign failed' }

# 7) 签名（首次自动生成 keystore）
$ks = Join-Path $base 'instand.keystore'
if(-not (Test-Path $ks)){
  $keytool = 'C:\Program Files\Java\jdk-26.0.2\bin\keytool.exe'
& $keytool -genkeypair -v -keystore $ks -storepass instand -keypass instand -alias instand -keyalg RSA -keysize 2048 -validity 10000 -dname "CN=Instand, OU=Instand, O=Instand, C=CN"
}
$env:JAVA_HOME = 'C:\Program Files\Java\jdk-26.0.2'
& (Join-Path $bt 'apksigner.bat') sign --ks $ks --ks-pass pass:instand --key-pass pass:instand --ks-key-alias instand --out $out (Join-Path $build 'aligned.apk')
if($LASTEXITCODE -ne 0){ throw 'apksigner failed' }
& (Join-Path $bt 'apksigner.bat') verify --print-certs $out
Write-Output ('APK_DONE ' + $out + ' size=' + [math]::Round((Get-Item $out).Length/1MB,2) + 'MB')
