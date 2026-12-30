@echo off
chcp 65001 >nul
echo ========================================
echo   贝兹护眼 - 打包为 Windows EXE
echo ========================================
echo.

:: 检查 Node.js
where node >nul 2>nul
if %errorlevel% neq 0 (
    echo [错误] 未检测到 Node.js，请先安装：https://nodejs.org/
    pause
    exit /b 1
)

echo [1/3] 安装依赖...
call npm ci
if %errorlevel% neq 0 (
    echo [错误] 安装依赖失败
    pause
    exit /b 1
)

echo.
echo [2/3] 生成应用图标...
call node create-icon.js
if %errorlevel% neq 0 (
    echo [警告] 图标生成失败，将使用默认图标
)

echo.
echo [3/3] 打包应用...
call npm run build -- --publish never
if %errorlevel% neq 0 (
    echo [错误] 打包失败
    pause
    exit /b 1
)

echo.
echo ========================================
echo   打包完成！
echo   安装包位置: dist\贝兹护眼 Setup 1.3.4.exe
echo   便携版位置: dist\贝兹护眼 1.3.4.exe
echo ========================================
echo.
pause
