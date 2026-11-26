@echo off
rem Eski gunluk log indekslerini (otel-logs-YYYY-MM-DD) siler; bugunun ve dunun indeksine dokunmaz.
rem RootLens deney arsivleri ayri SQLite veritabanindadir; bu islem onlari etkilemez.
rem Silmeden once listeyi gosterir ve EVET yazilmasini ister.
powershell.exe -NoProfile -ExecutionPolicy Bypass -Command ^
  "$port = (docker port opensearch 9200 | Select-Object -First 1).Split(':')[-1];" ^
  "$base = 'http://localhost:' + $port;" ^
  "$keep = @((Get-Date).ToUniversalTime().ToString('yyyy-MM-dd'), (Get-Date).ToUniversalTime().AddDays(-1).ToString('yyyy-MM-dd'));" ^
  "$all = (Invoke-RestMethod ($base + '/_cat/indices/otel-logs-*?format=json')) | Sort-Object index;" ^
  "$old = $all | Where-Object { $keep -notcontains $_.index.Substring(10) };" ^
  "if (-not $old) { 'Silinecek eski indeks yok.'; exit 0 };" ^
  "$old | ForEach-Object { '{0}  {1} belge  {2}' -f $_.index, $_.'docs.count', $_.'store.size' };" ^
  "$answer = Read-Host 'Bu indeksler kalici olarak silinsin mi? Onay icin EVET yazin';" ^
  "if ($answer -ne 'EVET') { 'Iptal edildi, hicbir sey silinmedi.'; exit 0 };" ^
  "$old | ForEach-Object { Invoke-RestMethod -Method Delete ($base + '/' + $_.index) | Out-Null; 'silindi: ' + $_.index }"
pause
