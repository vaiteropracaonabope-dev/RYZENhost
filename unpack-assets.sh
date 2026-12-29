#!/bin/sh
set -eu
cat assets-parts/part-* > /tmp/onze-html.gz
printf '%s  %s\n' 'a17df514dc23c599c11df3701b30aa3600bbe6da7b8e4f4876961503f98f466a' '/tmp/onze-html.gz' | sha256sum -c -
gzip -dc /tmp/onze-html.gz > ONZE.html
rm -f /tmp/onze-html.gz
