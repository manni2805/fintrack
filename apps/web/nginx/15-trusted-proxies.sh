#!/bin/sh
# Writes nginx's real-IP settings from TRUSTED_PROXIES (ADR 0020): a comma- or space-separated list
# of addresses or CIDR ranges of the self-hoster's reverse proxy. For a request from one of them,
# nginx takes the client address from X-Forwarded-For (the rightmost address that is not trusted).
# Empty: the direct peer is the client and X-Forwarded-For is ignored.
set -eu

dir=/tmp/nginx
out="$dir/trusted-proxies.conf"
mkdir -p "$dir"

entries=$(printf '%s' "${TRUSTED_PROXIES:-}" | tr ',' ' ')
{
  echo "# Generated at container start from TRUSTED_PROXIES. Do not edit."
  count=0
  for entry in $entries; do
    case "$entry" in
      *[!0-9A-Fa-f.:/]* | "")
        echo "15-trusted-proxies.sh: TRUSTED_PROXIES contains an invalid entry: $entry" >&2
        exit 1
        ;;
    esac
    echo "set_real_ip_from $entry;"
    count=$((count + 1))
  done
  if [ "$count" -gt 0 ]; then
    echo "real_ip_header X-Forwarded-For;"
    echo "real_ip_recursive on;"
  fi
} > "$out"

echo "15-trusted-proxies.sh: $(grep -c '^set_real_ip_from' "$out" || true) trusted proxy entries"
