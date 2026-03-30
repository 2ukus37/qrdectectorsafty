# QR Code Detector Extension Setup Script
# Run this script to download required dependencies

Write-Host "Setting up QR Code Detector Extension..." -ForegroundColor Cyan

# Download jsQR library
Write-Host "Downloading jsQR library..." -ForegroundColor Yellow
$jsQRUrl = "https://cdn.jsdelivr.net/npm/jsqr@1.4.0/dist/jsQR.min.js"
$jsQRPath = Join-Path $PSScriptRoot "jsQR.min.js"

try {
    Invoke-WebRequest -Uri $jsQRUrl -OutFile $jsQRPath
    Write-Host "jsQR library downloaded successfully!" -ForegroundColor Green
} catch {
    Write-Host "Failed to download jsQR. Please download manually from:" -ForegroundColor Red
    Write-Host $jsQRUrl -ForegroundColor Yellow
}

# Create PNG icons from SVG (requires Inkscape or ImageMagick)
Write-Host "`nCreating PNG icons..." -ForegroundColor Yellow

$iconSizes = @(16, 48, 128)
$iconsDir = Join-Path $PSScriptRoot "icons"

# Try using PowerShell to create simple PNG icons
foreach ($size in $iconSizes) {
    $pngPath = Join-Path $iconsDir "icon$size.png"
    
    # Create a simple colored square as icon placeholder
    # For production, use proper icon conversion tools
    
    Add-Type -AssemblyName System.Drawing
    
    $bitmap = New-Object System.Drawing.Bitmap($size, $size)
    $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
    
    # Create gradient-like effect
    $brush1 = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(102, 126, 234))
    $graphics.FillRectangle($brush1, 0, 0, $size, $size)
    
    # Draw QR-like pattern
    $whiteBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::White)
    $unit = [math]::Floor($size / 8)
    
    # Top-left finder pattern
    $graphics.FillRectangle($whiteBrush, $unit, $unit, $unit*2, $unit*2)
    
    # Top-right finder pattern  
    $graphics.FillRectangle($whiteBrush, $size - $unit*3, $unit, $unit*2, $unit*2)
    
    # Bottom-left finder pattern
    $graphics.FillRectangle($whiteBrush, $unit, $size - $unit*3, $unit*2, $unit*2)
    
    $bitmap.Save($pngPath, [System.Drawing.Imaging.ImageFormat]::Png)
    
    $graphics.Dispose()
    $bitmap.Dispose()
    
    Write-Host "Created icon$size.png" -ForegroundColor Green
}

Write-Host "`nSetup complete!" -ForegroundColor Cyan
Write-Host "`nTo install the extension:" -ForegroundColor White
Write-Host "1. Open Chrome and go to chrome://extensions" -ForegroundColor Gray
Write-Host "2. Enable 'Developer mode' (top right)" -ForegroundColor Gray
Write-Host "3. Click 'Load unpacked'" -ForegroundColor Gray
Write-Host "4. Select this folder: $PSScriptRoot" -ForegroundColor Gray
