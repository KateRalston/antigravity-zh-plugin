# 用 Windows 自带的 Windows Installer 接口（WindowsInstaller.Installer）生成 MSI，不依赖 WiX，也不编译任何程序。
# 用法：powershell -NoProfile -ExecutionPolicy Bypass -File make-msi.ps1 -Version 1.0.0
param(
  [string]$Version = '1.0.0',
  [string]$PkgDir = (Join-Path $PSScriptRoot '..\..\Antigravity中文插件'),
  [string]$OutDir = (Join-Path $PSScriptRoot '..\..\dist'),
  [string]$Work = (Join-Path $env:TEMP 'agzh-msi-work')
)
$ErrorActionPreference = 'Stop'

$UpgradeCode = '{6CCC3844-5479-4855-B1BA-736647F2D2FA}'
$ShortcutComponentId = '{E4BEBFCF-A92C-4B2E-B262-A4515CD46217}'

$PkgDir = (Resolve-Path $PkgDir).Path
New-Item -ItemType Directory -Force $OutDir | Out-Null
$OutDir = (Resolve-Path $OutDir).Path
$OutMsi = Join-Path $OutDir "Antigravity中文插件-$Version.msi"
if (Test-Path $Work) { Remove-Item -Recurse -Force $Work }
New-Item -ItemType Directory -Force (Join-Path $Work 'stage') | Out-Null

$files = Get-ChildItem -Recurse -File $PkgDir | ForEach-Object { $_.FullName.Substring($PkgDir.Length + 1) } | Sort-Object -CaseSensitive

# ---------- 压缩包（makecab 为系统自带） ----------
$ddf = @(
  '.OPTION EXPLICIT', '.Set CabinetNameTemplate=agzh.cab', ".Set DiskDirectoryTemplate=$Work",
  '.Set Cabinet=on', '.Set Compress=on', '.Set CompressionType=LZX', '.Set MaxDiskSize=0',
  '.Set CabinetFileCountThreshold=0', '.Set FolderFileCountThreshold=0', '.Set FolderSizeThreshold=0',
  '.Set MaxCabinetSize=0', '.Set UniqueFiles=on', ".Set RptFileName=$Work\cab.rpt", ".Set InfFileName=$Work\cab.inf"
)
for ($i = 0; $i -lt $files.Count; $i++) {
  $key = 'F' + ($i + 1)
  Copy-Item -LiteralPath (Join-Path $PkgDir $files[$i]) -Destination (Join-Path $Work "stage\$key")
  $ddf += "`"$Work\stage\$key`" $key"
}
[IO.File]::WriteAllLines("$Work\agzh.ddf", $ddf, [Text.Encoding]::ASCII)
& makecab.exe /F "$Work\agzh.ddf" | Out-Null
if ($LASTEXITCODE -ne 0 -or -not (Test-Path "$Work\agzh.cab")) { throw 'makecab 失败' }

# ---------- 数据库 ----------
$inst = New-Object -ComObject WindowsInstaller.Installer
if (Test-Path $OutMsi) { Remove-Item -Force $OutMsi }
$db = $inst.OpenDatabase($OutMsi, 3)   # 3 = 新建
[IO.File]::WriteAllText("$Work\codepage.idt", "`r`n`r`n936`t_ForceCodepage`r`n", [Text.Encoding]::ASCII)
$db.Import($Work, 'codepage.idt')

function Invoke-Sql([string]$sql, [object[]]$values = @()) {
  try { $view = $db.OpenView($sql) } catch { throw "SQL 出错：$sql" }
  if ($values.Count -gt 0) {
    $rec = $inst.CreateRecord($values.Count)
    for ($i = 0; $i -lt $values.Count; $i++) {
      $v = $values[$i]
      if ($null -eq $v) { continue }
      if ($v -is [int]) { $rec.IntegerData($i + 1) = $v } else { $rec.StringData($i + 1) = [string]$v }
    }
    $view.Execute($rec) | Out-Null
  } else { $view.Execute() | Out-Null }
  $view.Close() | Out-Null
}
$colCache = @{}
function Add-Row([string]$table, [object[]]$values) {
  if (-not $colCache.ContainsKey($table)) {
    # MSI 的 INSERT 必须写出列名：从表结构里读出来
    $names = @()
    $v = $db.OpenView("SELECT ``Name``, ``Number`` FROM ``_Columns`` WHERE ``Table`` = '$table'"); $v.Execute()
    while ($r = $v.Fetch()) { $names += [pscustomobject]@{ N = $r.IntegerData(2); S = $r.StringData(1) } }
    $v.Close()
    $colCache[$table] = ($names | Sort-Object N | ForEach-Object { '`' + $_.S + '`' }) -join ','
  }
  Invoke-Sql ("INSERT INTO ``$table`` (" + $colCache[$table] + ') VALUES (' + ((1..$values.Count | ForEach-Object { '?' }) -join ',') + ')') $values
}

@(
  'CREATE TABLE `Property` (`Property` CHAR(72) NOT NULL, `Value` LONGCHAR NOT NULL LOCALIZABLE PRIMARY KEY `Property`)',
  'CREATE TABLE `Directory` (`Directory` CHAR(72) NOT NULL, `Directory_Parent` CHAR(72), `DefaultDir` CHAR(255) NOT NULL LOCALIZABLE PRIMARY KEY `Directory`)',
  'CREATE TABLE `Component` (`Component` CHAR(72) NOT NULL, `ComponentId` CHAR(38), `Directory_` CHAR(72) NOT NULL, `Attributes` SHORT NOT NULL, `Condition` CHAR(255), `KeyPath` CHAR(72) PRIMARY KEY `Component`)',
  'CREATE TABLE `Feature` (`Feature` CHAR(38) NOT NULL, `Feature_Parent` CHAR(38), `Title` CHAR(64) LOCALIZABLE, `Description` CHAR(255) LOCALIZABLE, `Display` SHORT, `Level` SHORT NOT NULL, `Directory_` CHAR(72), `Attributes` SHORT NOT NULL PRIMARY KEY `Feature`)',
  'CREATE TABLE `FeatureComponents` (`Feature_` CHAR(38) NOT NULL, `Component_` CHAR(72) NOT NULL PRIMARY KEY `Feature_`, `Component_`)',
  'CREATE TABLE `File` (`File` CHAR(72) NOT NULL, `Component_` CHAR(72) NOT NULL, `FileName` CHAR(255) NOT NULL LOCALIZABLE, `FileSize` LONG NOT NULL, `Version` CHAR(72), `Language` CHAR(20), `Attributes` SHORT, `Sequence` LONG NOT NULL PRIMARY KEY `File`)',
  'CREATE TABLE `Media` (`DiskId` SHORT NOT NULL, `LastSequence` LONG NOT NULL, `DiskPrompt` CHAR(64) LOCALIZABLE, `Cabinet` CHAR(255), `VolumeLabel` CHAR(32), `Source` CHAR(72) PRIMARY KEY `DiskId`)',
  'CREATE TABLE `InstallExecuteSequence` (`Action` CHAR(72) NOT NULL, `Condition` CHAR(255), `Sequence` SHORT PRIMARY KEY `Action`)',
  'CREATE TABLE `InstallUISequence` (`Action` CHAR(72) NOT NULL, `Condition` CHAR(255), `Sequence` SHORT PRIMARY KEY `Action`)',
  'CREATE TABLE `CustomAction` (`Action` CHAR(72) NOT NULL, `Type` SHORT NOT NULL, `Source` CHAR(72), `Target` CHAR(255) PRIMARY KEY `Action`)',
  'CREATE TABLE `Upgrade` (`UpgradeCode` CHAR(38) NOT NULL, `VersionMin` CHAR(20), `VersionMax` CHAR(20), `Language` CHAR(255), `Attributes` LONG NOT NULL, `Remove` CHAR(255), `ActionProperty` CHAR(72) NOT NULL PRIMARY KEY `UpgradeCode`, `VersionMin`, `VersionMax`, `Language`, `Attributes`)',
  'CREATE TABLE `Registry` (`Registry` CHAR(72) NOT NULL, `Root` SHORT NOT NULL, `Key` CHAR(255) NOT NULL LOCALIZABLE, `Name` CHAR(255) LOCALIZABLE, `Value` LONGCHAR LOCALIZABLE, `Component_` CHAR(72) NOT NULL PRIMARY KEY `Registry`)',
  'CREATE TABLE `Shortcut` (`Shortcut` CHAR(72) NOT NULL, `Directory_` CHAR(72) NOT NULL, `Name` CHAR(128) NOT NULL LOCALIZABLE, `Component_` CHAR(72) NOT NULL, `Target` CHAR(72) NOT NULL, `Arguments` CHAR(255), `Description` CHAR(255) LOCALIZABLE, `Hotkey` SHORT, `Icon_` CHAR(72), `IconIndex` SHORT, `ShowCmd` SHORT, `WkDir` CHAR(72) PRIMARY KEY `Shortcut`)',
  'CREATE TABLE `RemoveFile` (`FileKey` CHAR(72) NOT NULL, `Component_` CHAR(72) NOT NULL, `FileName` CHAR(255) LOCALIZABLE, `DirProperty` CHAR(72) NOT NULL, `InstallMode` SHORT NOT NULL PRIMARY KEY `FileKey`)',
  'CREATE TABLE `AppSearch` (`Property` CHAR(72) NOT NULL, `Signature_` CHAR(72) NOT NULL PRIMARY KEY `Property`, `Signature_`)',
  'CREATE TABLE `DrLocator` (`Signature_` CHAR(72) NOT NULL, `Parent` CHAR(72), `Path` CHAR(255), `Depth` SHORT PRIMARY KEY `Signature_`, `Parent`, `Path`)',
  'CREATE TABLE `Signature` (`Signature` CHAR(72) NOT NULL, `FileName` CHAR(255) NOT NULL, `MinVersion` CHAR(20), `MaxVersion` CHAR(20), `MinSize` LONG, `MaxSize` LONG, `MinDate` LONG, `MaxDate` LONG, `Languages` CHAR(255) PRIMARY KEY `Signature`)',
  'CREATE TABLE `LaunchCondition` (`Condition` CHAR(255) NOT NULL, `Description` CHAR(255) NOT NULL LOCALIZABLE PRIMARY KEY `Condition`)'
) | ForEach-Object { Invoke-Sql $_ }

# 8.3 短文件名：MSI 的文件名要写成“短名|长名”
$script:shortSeq = 0
function Get-MsiName([string]$name) {
  if ($name -cmatch '^[A-Za-z0-9_\-]{1,8}(\.[A-Za-z0-9_\-]{1,3})?$') { return $name }
  $script:shortSeq++
  $ext = ([IO.Path]::GetExtension($name).TrimStart('.') -replace '[^A-Za-z0-9]', '')
  if ($ext.Length -gt 3) { $ext = $ext.Substring(0, 3) }
  $short = 'AGZ{0:000}~1' -f $script:shortSeq
  if ($ext) { $short += '.' + $ext.ToUpper() }
  return "$short|$name"
}
# 按相对路径算出固定的组件 GUID，同一个文件在各版本之间保持不变
function Get-ComponentGuid([string]$seed) {
  $h = [Security.Cryptography.MD5]::Create().ComputeHash([Text.Encoding]::UTF8.GetBytes('agzh-component:' + $seed.ToLowerInvariant()))
  $h[6] = ($h[6] -band 0x0F) -bor 0x30; $h[8] = ($h[8] -band 0x3F) -bor 0x80
  return '{' + ([guid]::new($h)).ToString().ToUpper() + '}'
}

$ProductCode = '{' + [guid]::NewGuid().ToString().ToUpper() + '}'
$props = [ordered]@{
  ProductCode = $ProductCode; UpgradeCode = $UpgradeCode
  ProductName = 'Antigravity 中文插件'; ProductVersion = $Version; ProductLanguage = '2052'
  Manufacturer = 'KateRalston'
  ARPCOMMENTS = '非官方社区插件，把 Antigravity 的界面翻译成简体中文。卸载时会把 Antigravity 还原为原版。由 Claude（Anthropic 的 AI 助手）协助开发。'
  ARPNOMODIFY = '1'; MSIRESTARTMANAGERCONTROL = 'Disable'
  SecureCustomProperties = 'OLDPRODUCTFOUND;AGZHAPPDIR'
}
foreach ($k in $props.Keys) { Add-Row 'Property' @($k, $props[$k]) }

# ---------- 目录 ----------
Add-Row 'Directory' @('TARGETDIR', $null, 'SourceDir')
Add-Row 'Directory' @('LocalAppDataFolder', 'TARGETDIR', '.')
Add-Row 'Directory' @('AGZHPROGRAMS', 'LocalAppDataFolder', 'Programs')
Add-Row 'Directory' @('INSTALLDIR', 'AGZHPROGRAMS', (Get-MsiName 'Antigravity中文插件'))
Add-Row 'Directory' @('ProgramMenuFolder', 'TARGETDIR', '.')
$dirKeys = @{ '' = 'INSTALLDIR' }
$script:dirSeq = 0
function Get-DirKey([string]$rel) {
  if ($dirKeys.ContainsKey($rel)) { return $dirKeys[$rel] }
  $parent = Split-Path $rel -Parent
  if ($null -eq $parent) { $parent = '' }
  $pk = Get-DirKey $parent
  $script:dirSeq++
  $k = "AGZHDIR$($script:dirSeq)"
  $pk = @($pk)[-1]
  Add-Row 'Directory' @($k, $pk, (Get-MsiName (Split-Path $rel -Leaf))) | Out-Null
  $dirKeys[$rel] = $k
  return $k
}

Add-Row 'Feature' @('Main', $null, 'Antigravity 中文插件', '中文界面与字体设置', 1, 1, 'INSTALLDIR', 0)

# ---------- 文件 ----------
$installCmdKey = $null; $readmeKey = $null
for ($i = 0; $i -lt $files.Count; $i++) {
  $rel = $files[$i]; $fk = 'F' + ($i + 1); $ck = 'C' + ($i + 1)
  $dir = Split-Path $rel -Parent; if ($null -eq $dir) { $dir = '' }
  $dk = Get-DirKey $dir
  Add-Row 'Component' @($ck, (Get-ComponentGuid $rel), $dk, 0, $null, $fk)
  Add-Row 'FeatureComponents' @('Main', $ck)
  $size = [int](Get-Item -LiteralPath (Join-Path $PkgDir $rel)).Length
  Add-Row 'File' @($fk, $ck, (Get-MsiName (Split-Path $rel -Leaf)), $size, $null, $null, 0, ($i + 1))
  if ($rel -eq '安装中文插件.cmd') { $installCmdKey = $fk }
  if ($rel -eq '使用说明.md') { $readmeKey = $fk }
}
if (-not $installCmdKey) { throw '缺少 安装中文插件.cmd' }
Add-Row 'Media' @(1, $files.Count, $null, '#agzh.cab', $null, $null)

# ---------- 开始菜单快捷方式（按用户安装，组件以注册表项为键） ----------
Add-Row 'Directory' @('AGZHMENU', 'ProgramMenuFolder', (Get-MsiName 'Antigravity 中文插件'))
Add-Row 'Component' @('CShortcut', $ShortcutComponentId, 'AGZHMENU', 4, $null, 'RegShortcut')
Add-Row 'FeatureComponents' @('Main', 'CShortcut')
Add-Row 'Registry' @('RegShortcut', 1, 'Software\AntigravityZhPlugin', 'installed', '#1', 'CShortcut')
Add-Row 'RemoveFile' @('RemoveMenuDir', 'CShortcut', $null, 'AGZHMENU', 2)
Add-Row 'Shortcut' @('SReapply', 'AGZHMENU', (Get-MsiName '重新应用 Antigravity 中文插件'), 'CShortcut', "[#$installCmdKey]", $null,
  'Antigravity 更新后界面变回英文时运行', $null, $null, $null, $null, 'INSTALLDIR')
if ($readmeKey) {
  Add-Row 'Shortcut' @('SReadme', 'AGZHMENU', (Get-MsiName '使用说明'), 'CShortcut', '[SystemFolder]notepad.exe', "`"[#$readmeKey]`"",
    'Antigravity 中文插件使用说明', $null, $null, $null, $null, 'INSTALLDIR')
}

# ---------- 检查 Antigravity 是否已安装 ----------
Add-Row 'AppSearch' @('AGZHAPPDIR', 'SigAntigravity')
Add-Row 'DrLocator' @('SigAntigravity', $null, '[LocalAppDataFolder]Programs\Antigravity\resources', 0)
Add-Row 'LaunchCondition' @('AGZHAPPDIR OR Installed OR REMOVE~="ALL"',
  '没有找到 Antigravity。请先安装 Antigravity（默认位置：当前用户的 AppData\Local\Programs\Antigravity），再运行此安装包。')

# ---------- 升级：新版本自动替换旧版本 ----------
Add-Row 'Upgrade' @($UpgradeCode, $null, $Version, $null, (256 -bor 1), $null, 'OLDPRODUCTFOUND')

# ---------- 自定义操作：调用插件安装程序给 Antigravity 打补丁 / 还原 ----------
# 34 = 在指定目录运行程序；+1024 = 延迟执行（写在安装脚本里，失败会整体回滚）
$cmd = '"[SystemFolder]cmd.exe" /c ""[INSTALLDIR]plugin\msi-run.cmd" '
Add-Row 'CustomAction' @('AGZH_Patch', (34 + 1024), 'INSTALLDIR', ($cmd + 'install"'))
Add-Row 'CustomAction' @('AGZH_Unpatch', (34 + 1024), 'INSTALLDIR', ($cmd + 'uninstall"'))

$ui = @(
  @('FindRelatedProducts', $null, 25), @('AppSearch', $null, 50), @('LaunchConditions', $null, 100),
  @('CostInitialize', $null, 800), @('FileCost', $null, 900), @('CostFinalize', $null, 1000),
  @('MigrateFeatureStates', $null, 1200), @('ExecuteAction', $null, 1300)
)
foreach ($r in $ui) { Add-Row 'InstallUISequence' $r }
$ex = @(
  @('FindRelatedProducts', $null, 25), @('AppSearch', $null, 50), @('LaunchConditions', $null, 100),
  @('CostInitialize', $null, 800), @('FileCost', $null, 900), @('CostFinalize', $null, 1000),
  @('MigrateFeatureStates', $null, 1200), @('InstallValidate', $null, 1400), @('InstallInitialize', $null, 1500),
  @('RemoveExistingProducts', $null, 1510),
  @('AGZH_Unpatch', 'REMOVE~="ALL" AND NOT UPGRADINGPRODUCTCODE', 1550),
  @('ProcessComponents', $null, 1600), @('UnpublishFeatures', $null, 1800), @('RemoveRegistryValues', $null, 2600),
  @('RemoveShortcuts', $null, 3200), @('RemoveFiles', $null, 3500), @('RemoveFolders', $null, 3600),
  @('CreateFolders', $null, 3700), @('InstallFiles', $null, 4000), @('CreateShortcuts', $null, 4500),
  @('WriteRegistryValues', $null, 5000),
  @('AGZH_Patch', 'NOT REMOVE~="ALL"', 5500),
  @('RegisterUser', $null, 6000), @('RegisterProduct', $null, 6100), @('PublishFeatures', $null, 6300),
  @('PublishProduct', $null, 6400), @('InstallFinalize', $null, 6600)
)
foreach ($r in $ex) { Add-Row 'InstallExecuteSequence' $r }

# ---------- 内嵌压缩包 ----------
$view = $db.OpenView('INSERT INTO `_Streams` (`Name`, `Data`) VALUES (?, ?)')
$rec = $inst.CreateRecord(2)
$rec.StringData(1) = 'agzh.cab'
$rec.SetStream(2, "$Work\agzh.cab")
$view.Execute($rec); $view.Close()

# ---------- 摘要信息 ----------
$si = $db.SummaryInformation(20)
$si.Property(1) = 936
$si.Property(2) = '安装数据库'
$si.Property(3) = 'Antigravity 中文插件'
$si.Property(4) = 'KateRalston'
$si.Property(5) = 'Installer'
$si.Property(6) = '非官方社区插件，把 Antigravity 的界面翻译成简体中文。由 Claude 协助开发。'
$si.Property(7) = 'Intel;2052'
$si.Property(9) = '{' + [guid]::NewGuid().ToString().ToUpper() + '}'
$si.Property(12) = Get-Date
$si.Property(13) = Get-Date
$si.Property(14) = 500        # 需要 Windows Installer 5.0
$si.Property(15) = 2 + 8      # 压缩文件 + 无需管理员权限
$si.Property(18) = 'make-msi.ps1 (Windows Installer)'
$si.Property(19) = 2
$si.Persist()

$db.Commit()
[Runtime.InteropServices.Marshal]::ReleaseComObject($db) | Out-Null
Remove-Item -Recurse -Force $Work
"OK  $($files.Count) 个文件  ProductCode $ProductCode"
"输出：$OutMsi"
