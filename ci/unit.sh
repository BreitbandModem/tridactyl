#! /bin/sh
cd "${0%/*}/.." || exit
yarn run build --no-native
"$(yarn bin)/jest" --config jest.config.unit.js src
