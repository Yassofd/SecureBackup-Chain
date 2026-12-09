#!/bin/sh
# Exécuté par l'image ipfs/kubo à chaque démarrage, avant le daemon.
# Le profil « server » filtre 172.16.0.0/12 : les nœuds ipfsN, qui se parlent
# sur le réseau Docker securebackup-net (172.20.0.0/16), ne pouvaient donc pas
# se connecter entre eux → réplication du cluster en échec (pin timeout).
# On garde tous les autres filtres du profil server.
set -e
ipfs config --json Swarm.AddrFilters '[
  "/ip4/10.0.0.0/ipcidr/8",
  "/ip4/100.64.0.0/ipcidr/10",
  "/ip4/127.0.0.0/ipcidr/8",
  "/ip4/169.254.0.0/ipcidr/16",
  "/ip4/192.0.0.0/ipcidr/24",
  "/ip4/192.0.2.0/ipcidr/24",
  "/ip4/192.168.0.0/ipcidr/16",
  "/ip4/198.18.0.0/ipcidr/15",
  "/ip4/198.51.100.0/ipcidr/24",
  "/ip4/203.0.113.0/ipcidr/24",
  "/ip4/240.0.0.0/ipcidr/4",
  "/ip6/::/ipcidr/3",
  "/ip6/::1/ipcidr/128",
  "/ip6/100::/ipcidr/64",
  "/ip6/2001:2::/ipcidr/48",
  "/ip6/2001:db8::/ipcidr/32",
  "/ip6/fc00::/ipcidr/7",
  "/ip6/fe80::/ipcidr/10"
]'
echo "[ipfs-init] Swarm.AddrFilters : réseau Docker 172.16.0.0/12 autorisé"
