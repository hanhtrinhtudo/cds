#!/usr/bin/env bash
# Use a fresh Docker project, a fresh database and generated test credentials.
set -euo pipefail
cd "$(dirname "$0")/.."
project="cds-quality-test-$(openssl rand -hex 5)"
work_root=${CDS_QUALITY_TEST_WORK_ROOT:-/workspace/scratch}
mkdir -p "$work_root"
work=$(mktemp -d "$work_root/$project".XXXXXX)
dev_pid=
compose() {
  env -u DOCKER_HOST -u DOCKER_CONTEXT -u DOCKER_TLS -u DOCKER_TLS_VERIFY -u DOCKER_CERT_PATH     docker --host=unix:///var/run/docker.sock compose --ansi never --env-file /dev/null -p "$project" -f "$work/compose.yaml" "$@"
}
cleanup() {
  local status=$?
  if [[ $status -ne 0 ]]; then
    echo "education-quality integration failed (exit $status); server log tail:" >&2
    tail -40 "$work/server.log" >&2 2>/dev/null || true
    if [[ -s "$work/compose.yaml" ]]; then compose ps >&2 2>/dev/null || true; fi
  fi
  if [[ -n "$dev_pid" ]]; then kill "$dev_pid" 2>/dev/null || true; wait "$dev_pid" 2>/dev/null || true; fi
  if [[ -s "$work/compose.yaml" ]]; then compose down -v >/dev/null 2>&1 || true; fi
}
trap cleanup EXIT
trap 'exit 130' INT TERM

export CDS_TEST_DB_PASSWORD="$(openssl rand -hex 24)"
export CDS_TEST_REST_SIGNING_KEY="$(openssl rand -hex 32)"
cat > "$work/compose.yaml" <<'YAML'
services:
  db:
    image: postgres:16-alpine@sha256:e7642ac3e515e24afb33f63eb6a21f3326e4c0ae6110129f5ef206ee48502c93
    environment:
      POSTGRES_PASSWORD: ${CDS_TEST_DB_PASSWORD:?}
    healthcheck:
      test: [CMD, pg_isready, -h, 127.0.0.1, -U, postgres]
      interval: 1s
      retries: 30
  rest:
    image: postgrest/postgrest:v12.2.12@sha256:5f4ce744539bbba786b4e24dbbd95bdb2a956dcf568c5374995a0ff4a68f5bd2
    ports:
      - "127.0.0.1::80"
    environment:
      PGRST_DB_URI: postgres://authenticator:${CDS_TEST_DB_PASSWORD:?}@db:5432/postgres
      PGRST_DB_SCHEMAS: public
      PGRST_DB_MAX_ROWS: 17
      PGRST_JWT_SECRET: ${CDS_TEST_REST_SIGNING_KEY:?}
    depends_on:
      db:
        condition: service_healthy
  gateway:
    image: caddy:2-alpine@sha256:003a97808e781aa9f7e75cc2f43d34d461099031faf5e20faefb9f61126836f0
    network_mode: service:rest
    volumes:
      - ./Caddyfile:/etc/caddy/Caddyfile:ro
    depends_on: [rest]
YAML
cat > "$work/Caddyfile" <<'CADDY'
:80 {
  handle_path /rest/v1/* {
    reverse_proxy 127.0.0.1:3000
  }
}
CADDY
compose up -d --wait db
sql() { compose exec -T db psql -X -U postgres -v ON_ERROR_STOP=1 -q "$@"; }
export CDS_TEST_ADMIN_PASSWORD="Aa9_$(openssl rand -hex 16)"
admin_hash=$(node -e 'console.log(require("bcryptjs").hashSync(process.env.CDS_TEST_ADMIN_PASSWORD, 10))')
{
  cat <<'SQL'
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT nullif(current_setting('request.jwt.claims', true)::jsonb ->> 'sub', '')::uuid
$$;
CREATE ROLE service_role NOLOGIN BYPASSRLS;
CREATE ROLE authenticator LOGIN NOINHERIT;
GRANT service_role TO authenticator;
SET client_min_messages TO WARNING;
SQL
  cat schema.sql
  printf "ALTER ROLE authenticator PASSWORD '%s';\n" "$CDS_TEST_DB_PASSWORD"
  printf "INSERT INTO users (id,full_name,email,password_hash,organization_name,role,account_status,management_scopes) VALUES ('a0000000-0000-4000-8000-000000000001','Test Admin','admin@example.test','%s','Ban CHQS xã Yên Thế','admin','active',jsonb_build_array('militia_yen_the'));\n" "$admin_hash"
  cat <<'SQL'
INSERT INTO units(id,name,type) VALUES ('a0000000-0000-4000-8000-000000000002','Ban CHQS xã Yên Thế','test');
INSERT INTO learning_topics(id,title,category,content,created_by)
VALUES ('local_topic','Synthetic course','Synthetic','Synthetic lesson','a0000000-0000-4000-8000-000000000001');
GRANT USAGE ON SCHEMA public, auth TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO service_role;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO service_role;
SQL
} | sql -1 -f -
unset admin_hash
compose up -d gateway
rest_address=$(compose port rest 80)
[[ "$rest_address" == 127.0.0.1:* ]]
export SUPABASE_URL="http://$rest_address"
export SUPABASE_SERVICE_ROLE_KEY="$(node -e 'process.stdout.write(require("jsonwebtoken").sign({role:"service_role"},process.env.CDS_TEST_REST_SIGNING_KEY))')"
# PostgREST loads its schema cache asynchronously after the SQL bootstrap.
# Wait until the gateway can actually serve the REST root before starting the
# app; otherwise the first API calls intermittently fail on a cold runner.
rest_ready=
for _ in $(seq 1 60); do
  if curl -fsS --max-time 2 -H "apikey: $SUPABASE_SERVICE_ROLE_KEY" -H "authorization: Bearer $SUPABASE_SERVICE_ROLE_KEY" "$SUPABASE_URL/rest/v1/" >/dev/null 2>&1; then rest_ready=1; break; fi
  sleep 1
done
[[ -n "$rest_ready" ]] || { echo "PostgREST gateway did not become ready" >&2; compose logs --tail=40 rest gateway >&2 || true; exit 1; }
export JWT_SECRET="$(openssl rand -hex 32)"
export PORT="$(node -e 'const s=require("net").createServer();s.listen(0,"127.0.0.1",()=>{console.log(s.address().port);s.close()})')"
export NODE_ENV=development
start_app() {
  # Starting the current source via the tsx loader leaves one PID to stop.
  # The probed free port can be claimed before the app binds it, so retry a
  # fresh port instead of failing the whole integration run.
  local attempt
  for attempt in 1 2 3; do
    export PORT="$(node -e 'const s=require("net").createServer();s.listen(0,"127.0.0.1",()=>{console.log(s.address().port);s.close()})')"
    node --import tsx server.ts > "$work/server.log" 2>&1 &
    dev_pid=$!
    for _ in $(seq 1 60); do
      if ! kill -0 "$dev_pid" 2>/dev/null; then break; fi
      if curl -fsS --max-time 2 "http://127.0.0.1:$PORT/api/units" >/dev/null 2>&1; then return; fi
      sleep 1
    done
    kill "$dev_pid" 2>/dev/null || true; wait "$dev_pid" 2>/dev/null || true; dev_pid=
    echo "app start attempt $attempt failed; retrying" >&2
  done
  tail -40 "$work/server.log" >&2
  return 1
}
start_app
export CDS_PHASE_LEARNER_PASSWORD="Aa8_$(openssl rand -hex 8)"
node scripts/education-quality-integration.mjs
node scripts/phase0203-api-integration.mjs
node scripts/wp01-api-integration.mjs
kill "$dev_pid"
wait "$dev_pid" || true
dev_pid=
start_app
node scripts/education-quality-integration.mjs --read-after-restart
node scripts/phase0203-api-integration.mjs --read-after-restart
