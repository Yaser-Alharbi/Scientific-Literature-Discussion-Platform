@echo off
rem Starts the app for testing by hand, with only the four test users in it.
rem The first run after a download also installs everything
cd /d "%~dp0"

netstat -an | findstr /r /c:":4000 .*LISTENING" /c:":8000 .*LISTENING" >nul && (
    echo Port 4000 or 8000 is already in use. Close the running servers and try again.
    pause
    exit /b 1
)

if not exist backend\.env goto no_keys
if not exist frontend\.env.local goto no_keys

call conda activate Discussion_Platform 2>nul || (
    echo First run: creating the conda environment...
    call conda create -y -q -n Discussion_Platform --override-channels -c conda-forge python=3.12 nodejs=22 || (pause & exit /b 1)
    call conda activate Discussion_Platform || (pause & exit /b 1)
)
python -c "import django" 2>nul || (
    echo First run: installing the backend...
    python -m pip install -q -r backend\requirements.txt || (pause & exit /b 1)
)
if not exist frontend\node_modules (
    echo First run: installing the frontend...
    pushd frontend
    call npm ci || (pause & exit /b 1)
    popd
)

rem Turns the test users on for this run only, so backend\.env stays as it is.
rem With it on, Django uses dev.sqlite3 and never opens db.sqlite3. Deleting it gives a clean start
set DEV_LOGIN=1
cd backend
if exist dev.sqlite3 del dev.sqlite3
python manage.py migrate || (pause & exit /b 1)
python manage.py seed_test_users || (pause & exit /b 1)

start "Backend" cmd /k python manage.py runserver 8000
cd ..\frontend
rem Browsers save logins per port, so on 4000 an earlier login on 3000 is not used
start "Frontend" cmd /k npm run dev -- -p 4000

echo Waiting for the servers...
curl -s -o nul --retry 60 --retry-delay 1 --retry-connrefused http://localhost:8000/api/test-users
curl -s -o nul --retry 60 --retry-delay 1 --retry-connrefused http://localhost:4000/Login
echo.
echo Ready. Open http://localhost:4000/Login
echo To stop, close the Backend and Frontend windows.
exit /b 0

:no_keys
echo The keys for Firebase, LiveKit and OpenAlex are missing.
echo Create backend\.env and frontend\.env.local from the two parts of .env.example and fill in your keys.
pause
exit /b 1
