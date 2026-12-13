cd "$(dirname "$0")"
for i in 0 1 2 3; do DET=$i ./.venv-modeller/Scripts/python.exe ek_hibrit_dedektor.py > .modeller_calisma/ek_hibrit_dedektor${i}_log.txt 2>&1; done
