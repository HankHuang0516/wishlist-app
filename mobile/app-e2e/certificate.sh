#!/usr/bin/env bash
# The App only speaks https. A throwaway certificate for the addresses the test phone calls; its key never leaves the runner.
# usage: certificate.sh <folder> <IP:address or DNS:name>...
set -euo pipefail
mkdir -p "$1"; cd "$1"; shift
names=$(IFS=,; echo "$*")
openssl req -x509 -newkey rsa:2048 -nodes -days 2 -keyout ca.key -out ca.crt -subj '/CN=Wishlist App E2E' \
  -addext 'basicConstraints=critical,CA:TRUE' -addext 'keyUsage=critical,keyCertSign' 2> /dev/null
openssl req -newkey rsa:2048 -nodes -keyout server.key -out server.csr -subj '/CN=Wishlist App E2E server' 2> /dev/null
printf 'subjectAltName=%s\nextendedKeyUsage=serverAuth\nbasicConstraints=CA:FALSE\n' "$names" > extra
openssl x509 -req -in server.csr -CA ca.crt -CAkey ca.key -CAcreateserial -days 2 -extfile extra -out server.crt 2> /dev/null
