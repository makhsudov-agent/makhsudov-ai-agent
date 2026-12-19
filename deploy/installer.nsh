; Makhsudov AI Agent: o'rnatuvchi qo'shimchalari (electron-builder nsis.include)
; Dastur o'chirilganda Windows bilan birga ishga tushish yozuvini ham olib tashlaydi.
; Yangilashda (ustiga o'rnatish) yozuv o'chsa ham zarari yo'q: dastur har ishga tushishda uni qayta yozadi.
!macro customUnInstall
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "uz.makhsudov.agents"
!macroend
