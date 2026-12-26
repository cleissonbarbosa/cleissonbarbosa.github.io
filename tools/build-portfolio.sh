#!/usr/bin/env bash
#
# Build the portfolio (portfolio/) into portfolio/dist, which
# _plugins/portfolio.rb publishes as the home page of the site.

set -eu

cd "$(dirname "$0")/../portfolio"

if [ ! -d node_modules ] || [ package-lock.json -nt node_modules ]; then
  npm ci --ignore-scripts
fi

npm run build
