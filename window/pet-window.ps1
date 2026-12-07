# Mohamed pet: a small transparent always-on-top window that shows the pose the
# mod writes to its state file. The mod starts this script and it closes when the
# mod unloads, or when the Claude process it belongs to is gone.
#
# Drag with the left mouse button. Right-click for Hide. Run /pet to bring it back.
param(
  [Parameter(Mandatory = $true)][string]$PosesDir,
  [Parameter(Mandatory = $true)][string]$StateFile,
  [int]$ParentPid = 0,
  [int]$Size = 170
)

$ErrorActionPreference = 'Stop'
$LogFile = Join-Path (Split-Path -Parent $StateFile) 'window.log'
function Write-Log([string]$m) { try { Add-Content -LiteralPath $LogFile -Value ("{0:HH:mm:ss} {1}" -f (Get-Date), $m) -Encoding UTF8 } catch {} }
trap { Write-Log ("error: " + $_); continue }
Write-Log "start poses=$PosesDir state=$StateFile"
Add-Type -AssemblyName PresentationFramework, PresentationCore, WindowsBase

# pose name -> file, from "05-laptop-working.png"
$files = @{}
Get-ChildItem -LiteralPath $PosesDir -Filter *.png | ForEach-Object {
  $files[($_.BaseName -replace '^\d+-', '')] = $_.FullName
}
$cache = @{}
function Get-PoseImage([string]$name) {
  if (-not $files.ContainsKey($name)) { $name = 'idle' }
  if (-not $cache.ContainsKey($name)) {
    $bmp = New-Object System.Windows.Media.Imaging.BitmapImage
    $bmp.BeginInit()
    $bmp.CacheOption = [System.Windows.Media.Imaging.BitmapCacheOption]::OnLoad
    $bmp.UriSource = New-Object System.Uri($files[$name])
    $bmp.EndInit()
    $bmp.Freeze()
    $cache[$name] = $bmp
  }
  $cache[$name]
}

$win = New-Object System.Windows.Window
$win.Title = 'Mohamed pet'
$win.WindowStyle = 'None'
# A plain (non-layered) window: some setups never draw WPF's transparent windows.
$win.Background = New-Object System.Windows.Media.SolidColorBrush ([System.Windows.Media.Color]::FromRgb(30, 30, 40))
$win.BorderBrush = New-Object System.Windows.Media.SolidColorBrush ([System.Windows.Media.Color]::FromRgb(90, 90, 120))
$win.BorderThickness = '1'
$win.WindowStartupLocation = 'Manual'
$win.Topmost = $true
$win.ShowInTaskbar = $false
$win.ResizeMode = 'NoResize'
$win.Width = $Size
$win.Height = $Size + 24
$area = [System.Windows.SystemParameters]::WorkArea
$win.Left = $area.Right - $win.Width - 24
$win.Top = $area.Bottom - $win.Height - 24

$panel = New-Object System.Windows.Controls.StackPanel
$img = New-Object System.Windows.Controls.Image
$img.Width = $Size
$img.Height = $Size
[System.Windows.Media.RenderOptions]::SetBitmapScalingMode($img, 'HighQuality')
$label = New-Object System.Windows.Controls.TextBlock
$label.HorizontalAlignment = 'Center'
$label.Foreground = [System.Windows.Media.Brushes]::White
$label.FontSize = 12
$label.Padding = '8,1,8,2'
[void]$panel.Children.Add($img)
[void]$panel.Children.Add($label)
$win.Content = $panel

$win.Add_MouseLeftButtonDown({ try { $win.DragMove() } catch {} })
$menu = New-Object System.Windows.Controls.ContextMenu
$hide = New-Object System.Windows.Controls.MenuItem
$hide.Header = 'Hide (run /pet to show again)'
$hide.Add_Click({ $win.Hide() })
[void]$menu.Items.Add($hide)
$win.ContextMenu = $menu

$script:poses = @('idle')
$script:frame = 0
$script:stamp = [datetime]::MinValue
$script:shownVersion = -1

function Read-State {
  if (-not (Test-Path -LiteralPath $StateFile)) { return }
  $t = (Get-Item -LiteralPath $StateFile).LastWriteTimeUtc
  if ($t -eq $script:stamp) { return }
  try { $s = Get-Content -LiteralPath $StateFile -Raw -Encoding UTF8 | ConvertFrom-Json } catch { return }
  $script:stamp = $t
  if ($s.poses -and $s.poses.Count -gt 0) { $script:poses = @($s.poses) }
  $label.Text = [string]$s.label
  $script:frame = 0
  if ($null -ne $s.show -and [int]$s.show -ne $script:shownVersion) {
    $script:shownVersion = [int]$s.show
    $win.Show(); $win.Activate() | Out-Null
  }
  $img.Source = Get-PoseImage $script:poses[0]
}

$poll = New-Object System.Windows.Threading.DispatcherTimer
$poll.Interval = [TimeSpan]::FromMilliseconds(300)
$poll.Add_Tick({
  if ($ParentPid -gt 0 -and -not (Get-Process -Id $ParentPid -ErrorAction SilentlyContinue)) { $win.Close(); return }
  Read-State
})
$rotate = New-Object System.Windows.Threading.DispatcherTimer
$rotate.Interval = [TimeSpan]::FromMilliseconds(1500)
$rotate.Add_Tick({
  if ($script:poses.Count -gt 1) {
    $script:frame = ($script:frame + 1) % $script:poses.Count
    $img.Source = Get-PoseImage $script:poses[$script:frame]
  }
})

$img.Source = Get-PoseImage 'idle'
$label.Text = 'idle'
$win.Add_Loaded({
  try { Read-State } catch { Write-Log ("read-state: " + $_) }
  Write-Log ("loaded at {0},{1} size {2}x{3} files={4} source={5}" -f $win.Left, $win.Top, $win.ActualWidth, $win.ActualHeight, $files.Count, $img.Source)
  $poll.Start(); $rotate.Start()
  $win.Activate() | Out-Null
})
$app = New-Object System.Windows.Application
$app.ShutdownMode = 'OnMainWindowClose'
[void]$app.Run($win)
