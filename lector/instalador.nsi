; Instalador de un clic del lector de Athena.
; Se instala solo para el usuario actual (sin administrador), deja acceso
; en el menú Inicio y se desinstala desde la Configuración de Windows como
; cualquier programa. No parte con Windows: se abre a mano.
Unicode True
RequestExecutionLevel user
Name "Athena Lector"
OutFile "Athena-Lector-Setup.exe"
InstallDir "$LOCALAPPDATA\AthenaLector"
BrandingText "Athena · Overlay para OBS"
VIProductVersion "1.4.0.0"
VIAddVersionKey "ProductName" "Athena Lector"
VIAddVersionKey "FileDescription" "Lector de rol en vivo para el overlay de Athena"
VIAddVersionKey "CompanyName" "Sofia Menzel"
VIAddVersionKey "FileVersion" "1.4.0.0"
VIAddVersionKey "ProductVersion" "1.4.0.0"

!include "MUI2.nsh"
!define MUI_ABORTWARNING
; Ícono real de Athena en instalador, desinstalador y acceso directo.
!define MUI_ICON "athena.ico"
!define MUI_UNICON "athena.ico"
; Bienvenida que anuncia antes de instalar qué hace, su privacidad, que
; se abre a mano y que al primer arranque descarga los íconos.
!define MUI_WELCOMEPAGE_TITLE "$(TituloBienvenida)"
!define MUI_WELCOMEPAGE_TEXT "$(TextoBienvenida)"
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_RUN "$INSTDIR\Athena-Lector.exe"
!define MUI_FINISHPAGE_RUN_TEXT "Abrir el lector ahora / Open the reader now"
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
; Sin MUI_LANGDLL_DISPLAY a propósito: eso mostraría un diálogo para
; elegir idioma. Sin él, NSIS elige solo el idioma de Windows de la
; persona (español o inglés); si no calza ninguno, usa el primero de
; esta lista, por eso inglés va primero como respaldo.
!insertmacro MUI_LANGUAGE "English"
!insertmacro MUI_LANGUAGE "Spanish"
LangString TituloBienvenida ${LANG_SPANISH} "Athena Lector: tu rol en vivo, automático"
LangString TituloBienvenida ${LANG_ENGLISH} "Athena Reader: your live role, automatically"
LangString TextoBienvenida ${LANG_SPANISH} "Este programa opcional pone la insignia de tu rol en tu overlay de Athena mientras juegas, sin que aprietes nada.$\r$\n$\r$\nPrivacidad: solo mira la franja de tus habilidades en tu pantalla. No manda capturas, no lee tus archivos y no toca el juego. Política completa: https://soofiaa.github.io/athena-bot/privacy.html$\r$\n$\r$\nNo parte con Windows: ábrelo desde el menú Inicio cuando vayas a jugar. Al cerrar su ventana queda en la barra de tareas, junto al reloj; para salir de verdad, clic derecho en su ícono y Salir. Solo mira tu pantalla cuando Overwatch está en primer plano. Puedes desinstalarlo cuando quieras desde la Configuración de Windows.$\r$\n$\r$\nAl abrirlo por primera vez descarga los íconos de las habilidades desde internet (cerca de un minuto). Después revisa solo, una vez al día, si hay héroes nuevos.$\r$\n$\r$\nToca Siguiente para instalarlo."
LangString TextoBienvenida ${LANG_ENGLISH} "This optional program puts your role badge on your Athena overlay while you play, without you pressing anything.$\r$\n$\r$\nPrivacy: it only looks at the ability icon strip on your screen. It sends no screenshots, reads none of your files, and does not touch the game. Full policy: https://soofiaa.github.io/athena-bot/privacy.html$\r$\n$\r$\nIt does not start with Windows: open it from the Start menu when you are going to play. Closing its window keeps it in the taskbar, next to the clock; to really quit, right-click its icon and choose Quit. It only looks at your screen while Overwatch is in the foreground. You can uninstall it any time from Windows Settings.$\r$\n$\r$\nThe first time it opens, it downloads the ability icons from the internet (about a minute). After that it checks by itself, once a day, for new heroes.$\r$\n$\r$\nClick Next to install it."

Section "Athena Lector"
  SetOutPath "$INSTDIR"
  ; Cerrar una copia anterior si está corriendo, para poder reemplazarla.
  nsExec::Exec 'taskkill /IM Athena-Lector.exe /F'
  Sleep 500
  File "Athena-Lector.exe"
  WriteUninstaller "$INSTDIR\Desinstalar.exe"
  CreateShortcut "$SMPROGRAMS\Athena Lector.lnk" "$INSTDIR\Athena-Lector.exe" "" "$INSTDIR\Athena-Lector.exe" 0
  ; Ya no parte con Windows: quitar lo que dejaron las versiones hasta la
  ; 1.2.1 (la segunda clave la crea Windows al tocarlo en Inicio).
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "AthenaLector"
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run" "AthenaLector"
  ; Aparece en Configuración > Aplicaciones para desinstalar fácil.
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\AthenaLector" "DisplayName" "Athena Lector"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\AthenaLector" "UninstallString" '"$INSTDIR\Desinstalar.exe"'
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\AthenaLector" "DisplayVersion" "1.4.0"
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
  RMDir /r "$APPDATA\AthenaLector\iconos"
  ; Retratos que descargaban las versiones hasta la 1.3.
  RMDir /r "$APPDATA\AthenaLector\plantillas"
  RMDir "$APPDATA\AthenaLector"
  RMDir "$INSTDIR"
  Delete "$SMPROGRAMS\Athena Lector.lnk"
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "AthenaLector"
  DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\AthenaLector"
SectionEnd
