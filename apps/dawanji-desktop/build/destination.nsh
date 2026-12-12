; Only rewrite known legacy folder names, never an explicit /D override.
!macro DawanjiDestination folder
  !ifndef BUILD_UNINSTALLER
    ${If} ${folder} != ""
      Push $0
      Push $1
      StrCpy $0 "${folder}"
      ${GetFileName} "$0" $1
      ${If} $1 == "${APP_FILENAME}"
        ${GetParent} "$0" $0
        ${GetFileName} "$0" $1
      ${EndIf}
      ${If} $1 == "desktop-pet-manager"
      ${OrIf} $1 == "pet-stage"
        ${GetParent} "$0" $0
        StrCpy ${folder} "$0\${APP_FILENAME}"
      ${EndIf}
      Pop $1
      Pop $0
    ${EndIf}
  !endif
!macroend
