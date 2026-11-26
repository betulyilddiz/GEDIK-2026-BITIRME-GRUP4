$ErrorActionPreference = "Stop"
$settingsFile = Join-Path $PSScriptRoot "..\.env"
if ((Test-Path -LiteralPath $settingsFile) -and ((Get-Content -LiteralPath $settingsFile) -match '^\s*GEMINI_API_KEY\s*=')) {
    $previousKey = $env:GEMINI_API_KEY
    $previousModel = $env:GEMINI_MODEL
    try {
        Remove-Item Env:\GEMINI_API_KEY -ErrorAction SilentlyContinue
        Remove-Item Env:\GEMINI_MODEL -ErrorAction SilentlyContinue
        & (Join-Path $PSScriptRoot "astronomy-live.cmd")
        $launchExitCode = $LASTEXITCODE
    } finally {
        if ($null -ne $previousKey) { $env:GEMINI_API_KEY = $previousKey }
        if ($null -ne $previousModel) { $env:GEMINI_MODEL = $previousModel }
    }
    exit $launchExitCode
}
$secret = Read-Host "Gemini API anahtarini girin (gizli)" -AsSecureString
$env:GEMINI_API_KEY = [System.Net.NetworkCredential]::new("", $secret).Password
if ([string]::IsNullOrWhiteSpace($env:GEMINI_API_KEY)) { throw "Anahtar bos olamaz." }
try {
    & (Join-Path $PSScriptRoot "astronomy-live.cmd")
    $launchExitCode = $LASTEXITCODE
} finally {
    Remove-Item Env:\GEMINI_API_KEY -ErrorAction SilentlyContinue
    $secret.Dispose()
}
exit $launchExitCode
