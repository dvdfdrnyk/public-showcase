#!/bin/sh
# risk-core: install, then run the test suite and the sample-portfolio demo
set -e
cd "$(dirname "$0")"
npm install
npm start
