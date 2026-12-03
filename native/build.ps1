$vc = 'C:\Program Files\Microsoft Visual Studio\18\Community\VC\Auxiliary\Build\vcvars64.bat'
Set-Location $PSScriptRoot
cmd /c "`"$vc`" >nul && cl /nologo /O2 /EHsc /MT appaudio.cpp /Fe:..\bin\appaudio.exe /link ole32.lib mmdevapi.lib" 2>&1 | Select-Object -Last 8
