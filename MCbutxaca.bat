@echo off
cd /d "%~dp0"
rem MCbutxaca local + sincronitzacio (mcsync). No tanquis aquesta finestra mentre el facis servir.
python mcsync.py --app
