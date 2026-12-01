# Start Research Assistant in development mode: backend API + interface.
# Usage:  powershell -ExecutionPolicy Bypass -File dev.ps1   then open http://localhost:5173
$root = $PSScriptRoot
$env:PYTHONIOENCODING = "utf-8"
Start-Process -WindowStyle Minimized -FilePath "uv" -ArgumentList "run","--project","backend","uvicorn","app.main:app","--app-dir","backend","--host","127.0.0.1","--port","47821" -WorkingDirectory $root
Start-Process -WindowStyle Minimized -FilePath "npm.cmd" -ArgumentList "run","dev" -WorkingDirectory "$root\app"
Start-Sleep -Seconds 4
Start-Process "http://localhost:5173"
