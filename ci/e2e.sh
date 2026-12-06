#! /bin/sh
cd "${0%/*}/.." || exit
yarn run build --old-native
yarn run make-zip
"$(yarn bin)/jest" --config jest.config.e2e.js --silent
