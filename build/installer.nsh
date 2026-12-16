; Close every running LuLune before installing/updating: old v1.x copies kept F6/F7/F12
; registered and locked the files.
!macro customInit
  nsExec::Exec 'taskkill /F /T /IM LuLuneAutoClicker.exe'
  Sleep 500
!macroend
