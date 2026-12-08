#!/bin/sh
# Writes nginx's real-IP settings from TRUSTED_PROXIES (ADR 0020): a comma- or space-separated list
# of addresses or CIDR ranges of the self-hoster's reverse proxy. For a request from one of them,
# nginx takes the client address from X-Forwarded-For (the rightmost address that is not trusted).
# Empty: the direct peer is the client and X-Forwarded-For is ignored.
# An invalid or too broad entry (0.0.0.0/0, ::/0, IPv4 shorter than /8, IPv6 shorter than /16)
# stops the container: trusting everyone would let any client choose its address.
set -euf

dir=/tmp/nginx
out="$dir/trusted-proxies.conf"
mkdir -p "$dir"

fail() {
  echo "15-trusted-proxies.sh: TRUSTED_PROXIES: $1" >&2
  exit 1
}

# Checks one entry; prints nothing, exits on an invalid one.
check_entry() {
  entry="$1"
  case "$entry" in
    */*) address="${entry%/*}"; prefix="${entry#*/}" ;;
    *) address="$entry"; prefix="" ;;
  esac
  if [ -n "$prefix" ]; then
    case "$prefix" in
      *[!0-9]* | "") fail "invalid prefix length in '$entry'" ;;
    esac
  fi
  case "$address" in
    *:*)
      case "$address" in
        *[!0-9A-Fa-f:.]* | "") fail "invalid IPv6 address in '$entry'" ;;
      esac
      if [ -n "$prefix" ] && { [ "$prefix" -lt 16 ] || [ "$prefix" -gt 128 ]; }; then
        fail "'$entry' is too broad or invalid: an IPv6 range must be /16 to /128"
      fi
      ;;
    *)
      echo "$address" | grep -Eq '^[0-9]{1,3}(\.[0-9]{1,3}){3}$' ||
        fail "invalid IPv4 address in '$entry'"
      old_ifs="$IFS"
      IFS=.
      for octet in $address; do
        [ "$octet" -le 255 ] || fail "invalid IPv4 address in '$entry'"
      done
      IFS="$old_ifs"
      if [ -n "$prefix" ] && { [ "$prefix" -lt 8 ] || [ "$prefix" -gt 32 ]; }; then
        fail "'$entry' is too broad or invalid: an IPv4 range must be /8 to /32"
      fi
      ;;
  esac
}

entries=$(printf '%s' "${TRUSTED_PROXIES:-}" | tr ',' ' ')
count=0
for entry in $entries; do
  check_entry "$entry"
  count=$((count + 1))
done

{
  echo "# Generated at container start from TRUSTED_PROXIES. Do not edit."
  for entry in $entries; do
    echo "set_real_ip_from $entry;"
  done
  if [ "$count" -gt 0 ]; then
    echo "real_ip_header X-Forwarded-For;"
    echo "real_ip_recursive on;"
  fi
} > "$out"

if [ "$count" -eq 0 ]; then
  echo "15-trusted-proxies.sh: WARNING: TRUSTED_PROXIES is empty, so X-Forwarded-For is ignored and every request counts as coming from the direct peer (your reverse proxy). Rate limits then apply to all users together. Set it to your reverse proxy's address (10.91.80.1 for one on the same host)." >&2
else
  echo "15-trusted-proxies.sh: $count trusted proxy entries"
fi
