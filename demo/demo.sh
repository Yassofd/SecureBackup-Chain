#!/bin/bash
# Enchaîne les étapes 1 à 8 (la panne, étape 9, se lance à part avec AVEC_PANNE=1).
cd "$(dirname "$0")"
for s in 0[1-8]-*.sh ${AVEC_PANNE:+09-panne.sh}; do ./"$s" || { echo "Arrêt à $s"; exit 1; }; read -rp $'\n[Entrée : étape suivante] ' _; done
