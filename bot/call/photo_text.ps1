# Rasmdagi matnni Windows OCR bilan o'qiydi. Natija: [{lang, text}] (UTF-8 JSON). 3 = OCR tili yo'q.
param([Parameter(Mandatory = $true)][string]$Path, [Parameter(Mandatory = $true)][string]$Out)
$ErrorActionPreference = 'Stop'
try {
  Add-Type -AssemblyName System.Runtime.WindowsRuntime
  [void][Windows.Storage.StorageFile, Windows.Storage, ContentType = WindowsRuntime]
  [void][Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime]
  [void][Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics, ContentType = WindowsRuntime]
  $asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]
  function Wait-Result($Operation, $Type) {
    $task = $asTask.MakeGenericMethod($Type).Invoke($null, @($Operation))
    [void]$task.Wait(30000)
    $task.Result
  }
  $languages = @([Windows.Media.Ocr.OcrEngine]::AvailableRecognizerLanguages)
  if ($languages.Count -eq 0) { exit 3 }
  $file = Wait-Result ([Windows.Storage.StorageFile]::GetFileFromPathAsync($Path)) ([Windows.Storage.StorageFile])
  $stream = Wait-Result ($file.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
  $decoder = Wait-Result ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
  # Mayda yozuv kattalashtirilsa aniqroq o'qiladi; juda katta rasm esa OCR chegarasiga sig'dirib kichraytiriladi
  $side = [Math]::Max($decoder.OrientedPixelWidth, $decoder.OrientedPixelHeight)
  $limit = [Math]::Min(5000, [Windows.Media.Ocr.OcrEngine]::MaxImageDimension)
  $scale = if ($side -gt $limit) { $limit / $side } elseif ($side -lt 1600) { [Math]::Min(3, 2400 / $side) } else { 1 }
  $transform = New-Object Windows.Graphics.Imaging.BitmapTransform
  $transform.ScaledWidth = [uint32][Math]::Max(1, [Math]::Round($decoder.PixelWidth * $scale))
  $transform.ScaledHeight = [uint32][Math]::Max(1, [Math]::Round($decoder.PixelHeight * $scale))
  $transform.InterpolationMode = [Windows.Graphics.Imaging.BitmapInterpolationMode]::Cubic
  $bitmap = Wait-Result ($decoder.GetSoftwareBitmapAsync([Windows.Graphics.Imaging.BitmapPixelFormat]::Bgra8, [Windows.Graphics.Imaging.BitmapAlphaMode]::Premultiplied, $transform, [Windows.Graphics.Imaging.ExifOrientationMode]::RespectExifOrientation, [Windows.Graphics.Imaging.ColorManagementMode]::DoNotColorManage)) ([Windows.Graphics.Imaging.SoftwareBitmap])
  $rows = @()
  foreach ($language in ($languages | Select-Object -First 4)) {
    $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage($language)
    if ($null -eq $engine) { continue }
    $result = Wait-Result ($engine.RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult])
    $rows += @{ lang = $language.LanguageTag; text = (($result.Lines | ForEach-Object { $_.Text }) -join "`n") }
  }
  $stream.Dispose()
  [IO.File]::WriteAllText($Out, (ConvertTo-Json -InputObject @($rows) -Compress), (New-Object Text.UTF8Encoding $false))
} catch {
  exit 1
}
exit 0
