; Instalador de un clic del lector de Athena.
; Se instala solo para el usuario actual (sin administrador), parte con
; Windows, deja acceso en el menú Inicio y se desinstala desde la
; Configuración de Windows como cualquier programa.
Unicode True
RequestExecutionLevel user
Name "Athena Lector"
OutFile "Athena-Lector-Setup.exe"
InstallDir "$LOCALAPPDATA\AthenaLector"
BrandingText "Athena · Overlay para OBS"
VIProductVersion "1.0.0.0"
VIAddVersionKey "ProductName" "Athena Lector"
VIAddVersionKey "FileDescription" "Lector de rol en vivo para el overlay de Athena"
VIAddVersionKey "CompanyName" "Sofia Menzel"
VIAddVersionKey "FileVersion" "1.0.0.0"

!include "MUI2.nsh"
!define MUI_ABORTWARNING
; Ícono real de Athena en instalador, desinstalador y acceso directo.
!define MUI_ICON "athena.ico"
!define MUI_UNICON "athena.ico"
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_RUN "$INSTDIR\Athena-Lector.exe"
!define MUI_FINISHPAGE_RUN_TEXT "Abrir el lector ahora / Open the reader now"
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "Spanish"
!insertmacro MUI_LANGUAGE "English"

Section "Athena Lector"
  SetOutPath "$INSTDIR"
  ; Cerrar una copia anterior si está corriendo, para poder reemplazarla.
  nsExec::Exec 'taskkill /IM Athena-Lector.exe /F'
  Sleep 500
  File "Athena-Lector.exe"
  WriteUninstaller "$INSTDIR\Desinstalar.exe"
  CreateShortcut "$SMPROGRAMS\Athena Lector.lnk" "$INSTDIR\Athena-Lector.exe" "" "$INSTDIR\Athena-Lector.exe" 0
  ; Parte solo con Windows, sin que la persona haga nada en cada partida.
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "AthenaLector" '"$INSTDIR\Athena-Lector.exe"'
  ; Aparece en Configuración > Aplicaciones para desinstalar fácil.
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\AthenaLector" "DisplayName" "Athena Lector"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\AthenaLector" "UninstallString" '"$INSTDIR\Desinstalar.exe"'
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\AthenaLector" "DisplayVersion" "1.0.0"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\AthenaLector" "Publisher" "Sofia Menzel"
  WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\AthenaLector" "NoModify" 1
  WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\AthenaLector" "NoRepair" 1
SectionEnd

Section "Uninstall"
  nsExec::Exec 'taskkill /IM Athena-Lector.exe /F'
  Sleep 500
  Delete "$INSTDIR\Athena-Lector.exe"
  Delete "$INSTDIR\Desinstalar.exe"
  Delete "$INSTDIR\config.json"
  ; La config con la vinculación vive en APPDATA (fuera de la instalación,
  ; para que actualizar no la borre); al desinstalar sí se elimina.
  Delete "$APPDATA\AthenaLector\config.json"
  RMDir /r "$APPDATA\AthenaLector\plantillas"
  RMDir "$APPDATA\AthenaLector"
  RMDir /r "$INSTDIR\plantillas"
  RMDir "$INSTDIR"
  Delete "$SMPROGRAMS\Athena Lector.lnk"
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "AthenaLector"
  DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\AthenaLector"
SectionEnd
