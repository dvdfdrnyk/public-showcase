#!/bin/sh
# cloud-platform: install, run the CDK tests, then synthesize every stack (no AWS account needed)
set -e
cd "$(dirname "$0")/infra"
npm install
npm start
