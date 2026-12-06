#! /bin/sh
cd "${0%/*}/.." || exit
(cd e2e_tests/sandboxes && npm ci --no-audit --no-fund)
yarn run build:sandboxes
yarn run build --old-native
yarn run make-zip
"$(yarn bin)/jest" --config jest.config.e2e.js --silent
