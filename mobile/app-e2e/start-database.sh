#!/usr/bin/env bash
# An empty Postgres on a macOS runner, which has no service containers. It listens on this machine only.
set -euo pipefail
export HOMEBREW_NO_AUTO_UPDATE=1
brew install -q postgresql@17
bin="$(brew --prefix postgresql@17)/bin" data="${RUNNER_TEMP:-/tmp}/postgres"
"$bin/initdb" -D "$data" -U postgres -A trust > /dev/null
"$bin/pg_ctl" -D "$data" -l "$data.log" -w start
