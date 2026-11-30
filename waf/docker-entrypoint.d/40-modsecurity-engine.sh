#!/bin/sh
# Przepisuje SecRuleEngine z pliku (może być zamontowany :ro) do kopii, którą czyta Nginx.
# MODSEC_RULE_ENGINE=DetectionOnly|On|Off
set -e
engine="${MODSEC_RULE_ENGINE:-DetectionOnly}"
case "$engine" in
  DetectionOnly|On|Off) ;;
  *) echo "MODSEC_RULE_ENGINE musi być DetectionOnly, On albo Off" >&2; exit 1 ;;
esac
sed "s/^SecRuleEngine .*/SecRuleEngine ${engine}/" /etc/modsecurity/modsecurity.conf > /tmp/modsecurity.runtime.conf
