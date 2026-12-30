param([Parameter(Mandatory=$true)][string]$NodeLicense)
$ErrorActionPreference = "Stop"
$root = (Resolve-Path "$PSScriptRoot/../..").Path
$node = (Get-Command node.exe).Source
if ((& $node -p 'process.arch') -ne 'x64') {throw 'Windows x64 Node.js required'}
if (!(Test-Path "$root/frontend/dist/index.html")) {throw 'Run npm run build:frontend first'}
if (!(Select-String -Path $NodeLicense -SimpleMatch 'Node.js is licensed')) {throw 'Provide the matching Node.js LICENSE'}
$stage = Join-Path ([IO.Path]::GetTempPath()) ("Rehab-SCRM-" + [guid]::NewGuid().ToString("N"))
$dest = Join-Path $stage 'Rehab-SCRM'
New-Item -ItemType Directory -Force -Path "$dest/runtime","$dest/backend","$dest/frontend","$dest/scripts/portable","$root/output" | Out-Null
Copy-Item -LiteralPath $node -Destination "$dest/runtime/node.exe"
Copy-Item -LiteralPath $NodeLicense -Destination "$dest/runtime/LICENSE.txt"
Copy-Item -LiteralPath "$PSScriptRoot/start.cjs","$PSScriptRoot/setup.html" -Destination "$dest/scripts/portable"
Copy-Item -LiteralPath "$root/frontend/dist" -Destination "$dest/frontend" -Recurse
Copy-Item -LiteralPath "$root/backend/lib" -Destination "$dest/backend" -Recurse
Copy-Item -LiteralPath "$root/backend/server.js","$root/backend/seed.js","$root/backend/init-admin.js" -Destination "$dest/backend"
$runtimeFiles = @(
 'better-sqlite3/lib','better-sqlite3/build/Release/better_sqlite3.node','better-sqlite3/package.json','better-sqlite3/LICENSE',
 'bcryptjs/index.js','bcryptjs/dist/bcrypt.js','bcryptjs/LICENSE','bcryptjs/package.json',
 'bindings/bindings.js','bindings/package.json','bindings/LICENSE.md',
 'file-uri-to-path/index.js','file-uri-to-path/package.json','file-uri-to-path/LICENSE'
)
foreach($file in $runtimeFiles) {
 $target = Split-Path "$dest/backend/node_modules/$file" -Parent
 New-Item -ItemType Directory -Path $target -Force | Out-Null
 Copy-Item -LiteralPath "$root/backend/node_modules/$file" -Destination $target -Recurse
}
$packages=(Get-Content "$root/frontend/package-lock.json" -Raw | ConvertFrom-Json -AsHashtable).packages
foreach($file in $packages.Keys){
 if(!$file -or $packages[$file].dev -or !(Test-Path "$root/frontend/$file")) {continue}
 foreach($license in (Get-ChildItem -File -Path "$root/frontend/$file" -Filter 'LICENSE*')) {
   Add-Content -LiteralPath "$dest/frontend/NOTICE.txt" -Value @("",$file, (Get-Content -LiteralPath $license.FullName -Raw))
 }
}
@('@echo off', 'cd /d "%~dp0"', 'chcp 65001 >nul', '".\runtime\node.exe" ".\scripts\portable\start.cjs" --open', 'if errorlevel 1 pause') | Set-Content -Encoding ascii "$dest/启动系统.cmd"
@"
Rehab SCRM   |   Windows x64 本机体验版

1. 将压缩包完整解压到本机有写入权限的新文件夹。
2. 双击「启动系统.cmd」，使用期间保留启动窗口。若浏览器未自动打开，请复制窗口内的本机地址。
3. 首次使用请填写机构名称，自行创建管理员账号和密码，然后登录。后续启动无需重复创建。
4. 可以直接浏览工作台、经营分析、客户管理和任务中心。客户、任务及跟进记录初始均为空。
5. 使用结束后点「退出登录」，再关闭启动窗口。重新打开会保留上次录入的内容。

本版本只在本机运行，地址为 http://127.0.0.1:18674。无需安装 Node、配置数据库或连接云服务。
仅供功能体验，请勿输入真实患者资料。AI 默认关闭，未配置外部服务和自动备份。
工作区数据保存在解压目录下的 local-workspace 中。请妥善保管，不要转发使用过的文件夹。
如需给其他人体验，请发送原始压缩包。机构正式上线请另行部署服务器。
"@ | Set-Content -Encoding utf8BOM "$dest/使用说明.txt"
$zip=Join-Path $root "output/Rehab-SCRM-Windows-x64.zip"
[IO.Compression.ZipFile]::CreateFromDirectory($stage,"$stage.zip")
Copy-Item -LiteralPath "$stage.zip" -Destination $zip -Force
Get-Item $zip | Select-Object FullName,Length
