@echo off
setlocal
cd /d "%~dp0"

if not exist ".venv\Scripts\activate.bat" (
    echo [ERROR] Virtual environment not found at .venv\Scripts\activate.bat
    echo Please create the virtual environment and install dependencies from requirements.txt first.
    pause
    exit /b 1
)

call ".venv\Scripts\activate.bat"

echo.
echo ============================================================
echo   FloodCast LK - Local Research Demonstration Server
echo   URL: http://127.0.0.1:8000
echo   Press Ctrl+C to stop the server.
echo ============================================================
echo.

start "" "http://127.0.0.1:8000"
python -m uvicorn backend.main:app --host 127.0.0.1 --port 8000

endlocal
