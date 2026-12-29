#!/bin/sh
set -eu
cat assets-parts/part-* > /tmp/skyarena-assets.tar.gz
printf '%s  %s\n' 'c4b56c111cfbc3c36ec39a8f57567509dc0cd900fa4da6e61a5d9cfe10952d8f' '/tmp/skyarena-assets.tar.gz' | sha256sum -c -
tar -xzf /tmp/skyarena-assets.tar.gz
rm -f /tmp/skyarena-assets.tar.gz
