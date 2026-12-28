#!/usr/bin/env bash
# The App only speaks https. A throwaway certificate for the address the test phone calls; its key never leaves the runner.
# usage: certificate.sh <folder>
set -euo pipefail
mkdir -p "$1"; cd "$1"
openssl req -x509 -newkey rsa:2048 -nodes -days 2 -keyout ca.key -out ca.crt -subj '/CN=Wishlist App E2E' \
  -addext 'basicConstraints=critical,CA:TRUE' -addext 'keyUsage=critical,keyCertSign' 2> /dev/null
openssl req -newkey rsa:2048 -nodes -keyout server.key -out server.csr -subj '/CN=10.0.2.2' 2> /dev/null
printf 'subjectAltName=IP:10.0.2.2,IP:127.0.0.1,DNS:localhost\nextendedKeyUsage=serverAuth\nbasicConstraints=CA:FALSE\n' > extra
openssl x509 -req -in server.csr -CA ca.crt -CAkey ca.key -CAcreateserial -days 2 -extfile extra -out server.crt 2> /dev/null
