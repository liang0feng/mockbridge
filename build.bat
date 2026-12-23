@echo off
setlocal enabledelayedexpansion

:: 1. 检查是否传入了版本参数
if "%~1"=="" (
    echo [ERROR] 缺少版本参数！
    echo 用法: build.bat ^<RELEASE_ID^>
    echo 示例: build.bat 20261201-2
    exit /b 1
)

set RELEASE_ID=%~1
set OUTPUT_FILE="mockbridge-%RELEASE_ID%.tar.gz"

echo ===================================================
echo 开始构建 Mockbridge，版本: %RELEASE_ID%
echo ===================================================

:: 2. 安装依赖
echo [1/3] 正在执行 npm ci...
call npm ci
if %errorlevel% neq 0 (
    echo [ERROR] npm ci 失败，请检查依赖或网络。
    exit /b 1
)

:: 3. 环境检查
echo [2/3] 正在执行 npm run env:check...
call npm run env:check
if %errorlevel% neq 0 (
    echo [ERROR] 环境检查失败。
    exit /b 1
)

:: 4. 构建
echo [3/3] 正在执行 npm run build...
call npm run build
if %errorlevel% neq 0 (
    echo [ERROR] 构建失败。
    exit /b 1
)

:: 5. 打包 (针对 Windows 的 tar 调整了排除路径写法)
echo [打包] 正在生成压缩包: %OUTPUT_FILE% ...
tar -czf %OUTPUT_FILE% ^
  --exclude=node_modules ^
  --exclude=.git ^
  --exclude=server/data ^
  --exclude=.vite ^
  --exclude=.kd ^
  --exclude=.claude ^
  --exclude=.aws ^
  --exclude=.codex ^
  --exclude=.agents ^
  --exclude=.env ^
  --exclude=.env.local ^
  --exclude=.env.development ^
  --exclude=.env.production ^
  --exclude=.env.test ^
  --exclude=".env.*.local" ^
  --exclude="mockbridge-*.tar.gz" ^
  .

if %errorlevel% neq 0 (
    echo [ERROR] 打包失败。
    exit /b 1
)

echo ===================================================
echo 构建成功！输出文件: %OUTPUT_FILE%
echo ===================================================
endlocal