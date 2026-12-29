#!/bin/sh
set -eu
cat assets-parts/part-* > /tmp/onze-html.gz
printf '%s  %s\n' 'c034af6896b810b397bdc5b5ff57873f1a36924337e5b3bdc2f2a903f1935a91' '/tmp/onze-html.gz' | sha256sum -c -
gzip -dc /tmp/onze-html.gz > ONZE.html
rm -f /tmp/onze-html.gz
