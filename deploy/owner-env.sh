# Sourced by backup.sh and restore-check.sh (run from deploy/). Prints the DATABASE_OWNER_URL line for docker --env-file.
# The owner belongs in deploy/.env.owner; deploy/.env is read only until the server is switched over, with a warning.
# The value is never printed to a log or put on a command line.
owner_env() {
  local line=''
  if [ -f .env.owner ]; then
    line=$(grep -m1 '^DATABASE_OWNER_URL=' .env.owner || true)
  else
    line=$(grep -m1 '^DATABASE_OWNER_URL=' .env 2>/dev/null || true)
    [ -n "$line" ] && echo "VAROVÁNÍ: DATABASE_OWNER_URL je ještě v deploy/.env. Přesuňte ho do deploy/.env.owner (docs/NASAZENI.md)." >&2
  fi
  if [ -z "${line#DATABASE_OWNER_URL=}" ]; then
    echo "CHYBA: DATABASE_OWNER_URL chybí v deploy/.env.owner (ani v deploy/.env není)." >&2
    return 1
  fi
  printf '%s\n' "$line"
}
