#!/bin/bash
# A lancer dans Oracle Cloud Shell : cree le serveur gratuit "convoi" des qu'Oracle a de la place.
# Uniquement les deux types "Always Free". S'arrete au premier serveur cree.
cd ~ || exit 1
C=$OCI_TENANCY; D=$HOME
curl -fsSL https://prefecture-paris.github.io/convoi/serveur/installer.sh -o installer.sh
echo "1a91afa31ae1be420b5481b4998d96ad968d4f5a4c47a5f4b051f2ba4738b39d  installer.sh" | sha256sum -c || exit 1
free() { oci compute instance list -c "$C" --display-name convoi --query 'data[?"lifecycle-state"!=`TERMINATED` && "lifecycle-state"!=`TERMINATING`].id | [0]' --raw-output 2>/dev/null; }
AD=$(oci iam availability-domain list -c "$C" --query 'data[0].name' --raw-output)
SUB=$(oci network subnet list -c "$C" --display-name 'public subnet-convoi' --query 'data[0].id' --raw-output)
[ -n "$AD" ] && [ -n "$SUB" ] || { echo "Reseau introuvable"; exit 1; }
[ -f .ssh/convoi ] || { mkdir -p .ssh; ssh-keygen -q -t rsa -b 3072 -N '' -C convoi -f .ssh/convoi; }
for n in $(seq 1 200); do
  if ! ID=$(free); then echo "$(date +%H:%M) connexion a Oracle interrompue, nouvel essai"; sleep 60; continue; fi # sans liste sure, on ne cree rien
  if [ -z "$ID" ]; then for S in VM.Standard.A1.Flex VM.Standard.E2.1.Micro; do
    IMG=$(oci compute image list -c "$C" --operating-system 'Canonical Ubuntu' --operating-system-version 24.04 --shape $S --sort-by TIMECREATED --query 'data[0].id' --raw-output 2>/dev/null)
    [[ $IMG == ocid1.image.* ]] || { sleep 20; continue; }
    X=(); [ $S = VM.Standard.A1.Flex ] && X=(--shape-config '{"ocpus":1,"memoryInGBs":6}')
    R=$(oci compute instance launch -c "$C" --availability-domain "$AD" --subnet-id "$SUB" --image-id "$IMG" --shape $S "${X[@]}" --display-name convoi --assign-public-ip true \
      --ssh-authorized-keys-file .ssh/convoi.pub --user-data-file "$D/installer.sh" --query data.id --raw-output 2>&1)
    if [[ $R == ocid1.instance.* ]]; then ID=$R; echo "Serveur cree : $S"; break; fi
    if grep -qiE 'capacity|TooManyRequests|timed out|InternalError|NotAuthenticated|Failed retrieving' <<<"$R"; then echo "$(date +%H:%M) essai $n, $S : pas de place"; else echo "$R" | tail -25; exit 1; fi
    sleep 5
  done; fi
  if [ -n "$ID" ]; then
    for k in $(seq 1 30); do IP=$(oci compute instance list-vnics --instance-id "$ID" --query 'data[0]."public-ip"' --raw-output 2>/dev/null); [ -n "$IP" ] && [ "$IP" != null ] && break; sleep 5; done
    echo "ADRESSE $IP"; echo "$IP" > convoi.ip; exit 0
  fi
  sleep 90
done
