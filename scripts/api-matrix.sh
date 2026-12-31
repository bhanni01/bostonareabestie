#!/usr/bin/env bash
# API smoke matrix for /api/enroll, /api/signup, /api/verify, /api/verify/resend and
# /api/cron/keepalive against a running server.
# Usage (from the repo root):  BASE=http://localhost:3100 bash scripts/api-matrix.sh
#
# Matches the code in src/app/api/*/route.ts:
#   - validation errors are 400; honeypot field is "bestie_hp" (src/lib/honeypot.ts).
#     The old "company" field is ordinary data now: sending it saves a real row.
#   - unsupported methods: JSON 405 with "Allow: POST" (src/lib/server/http.ts)
#   - limits: enroll 5/min per IP (counted before validation), signup 3/min per IP (valid bodies only)
# Every case sends its own X-Forwarded-For. Off Vercel the app keys on x-real-ip, else the LAST
# X-Forwarded-For hop, which is the one value we send, so cases never trip each other's limit and
# re-runs within the same minute still pass. Only the burst checks reuse one IP on purpose.
# Run it against `next start`, not production: Vercel overwrites X-Forwarded-For, so every case
# would share your real IP and hit 429.
#
# Valid submissions return 200 when a store is configured (or in `next dev`, which writes
# .data/*.jsonl). `next start` with no SUPABASE_* / SIGNUP_WEBHOOK_URL returns 503 instead.
# OK_STATUS=auto (default) probes once and expects whichever of 200/503 it sees.
#
# Email: the verify checks never send mail. /api/verify only gets junk or random tokens, and
# /api/verify/resend only gets invalid, missing or honeypot bodies (all answer 200, none send).
# The one "valid signup" case does schedule a verification email when a store is configured,
# so run this against a server WITHOUT RESEND_API_KEY (dev prints the link instead).
#
# Bot check: a build with NEXT_PUBLIC_TURNSTILE_SITE_KEY plus a server with TURNSTILE_SECRET_KEY
# refuses signup and resend bodies with no usable token (403 bot_check). The script detects which
# mode the server is in and expects the right answers. It never calls Cloudflare: these cases send
# no token or an oversized one, and both are refused before any network call.
set -u
BASE="${BASE:-http://localhost:3100}"
OK_STATUS="${OK_STATUS:-auto}"
RUN=$(( (RANDOM % 200) + 20 ))   # random /16 per run, so re-runs don't share limiter keys
n=0
pass=0; fail=0

# Sets $IP to a new address. Not called as $(ip): a subshell would lose the counter.
next_ip() { n=$((n+1)); IP="198.$RUN.$((n / 250)).$((n % 250 + 1))"; }

check() { # name url expected_status curl_args...
  local name="$1" url="$2" want="$3"; shift 3
  local out code body
  next_ip
  out=$(curl -s -w $'\n%{http_code}' -H "X-Forwarded-For: $IP" "$@" "$url")
  code="${out##*$'\n'}"; body="${out%$'\n'*}"
  if [[ "$code" == "$want" ]]; then pass=$((pass+1)); printf "PASS %-28s %s %s\n" "$name" "$code" "${body:0:120}"
  else fail=$((fail+1)); printf "FAIL %-28s want %s got %s %s\n" "$name" "$want" "$code" "${body:0:200}"; fi
}

J=(-H "Content-Type: application/json" -X POST)

check405() { # name url: GET must answer 405 with a JSON body and Allow: POST
  local name="$1" url="$2" h code allow
  next_ip
  h=$(curl -s -D - -H "X-Forwarded-For: $IP" -X GET "$url" | tr -d '\r')
  code=$(head -1 <<<"$h" | awk '{print $2}')
  allow=$(grep -i '^allow:' <<<"$h")
  if [[ "$code" == "405" ]] && grep -qi 'post' <<<"$allow" && grep -q '"method_not_allowed"' <<<"$h"; then
    pass=$((pass+1)); printf "PASS %-28s 405 %s\n" "$name" "$allow"
  else fail=$((fail+1)); printf "FAIL %-28s want 405 + Allow: POST + JSON, got %s %s\n" "$name" "${code:-none}" "${allow:-<no Allow>}"; fi
}
E="$BASE/api/enroll"
S="$BASE/api/signup"

if [[ "$OK_STATUS" == "auto" ]]; then
  next_ip
  OK_STATUS=$(curl -s -o /dev/null -w '%{http_code}' -H "X-Forwarded-For: $IP" "${J[@]}" \
    -d '{"email":"qa.probe@acme-test.io"}' "$E")
  [[ "$OK_STATUS" == "503" ]] && echo "note: no store configured (prod without env), valid cases expect 503"
  [[ "$OK_STATUS" != "200" && "$OK_STATUS" != "503" ]] && { echo "probe got $OK_STATUS, is the server up at $BASE?"; exit 1; }
fi

R="$BASE/api/verify/resend"
next_ip
BOT_PROBE=$(curl -s -o /dev/null -w '%{http_code}' -H "X-Forwarded-For: $IP" "${J[@]}" -d '{"email":"nope@"}' "$R")
if [[ "$BOT_PROBE" == "403" ]]; then
  echo "note: Turnstile is on, cases with no usable token expect 403 bot_check"
  SIGNUP_STATUS=403; RESEND_STATUS=403; RESEND_BODY='"reason":"bot_check"'
else
  echo "note: Turnstile is off, the bot check is skipped"
  SIGNUP_STATUS="$OK_STATUS"; RESEND_STATUS=200; RESEND_BODY='{"ok":true}'
fi

echo "---- /api/enroll"
check "work email"             "$E" "$OK_STATUS" "${J[@]}" -d '{"email":"qa.valid@acme-test.io"}'
check "school email"           "$E" "$OK_STATUS" "${J[@]}" -d '{"email":"qa.student@bu.edu"}'
check "normalized"             "$E" "$OK_STATUS" "${J[@]}" -d '{"email":"  QA.Upper@Acme-Test.IO "}'
check "personal email"         "$E" "$OK_STATUS" "${J[@]}" -d '{"email":"qa.personal@gmail.com"}'
check "malformed"              "$E" 400 "${J[@]}" -d '{"email":"nope@"}'
check "empty"                  "$E" 400 "${J[@]}" -d '{"email":""}'
check "bad json"               "$E" 400 "${J[@]}" -d '{"email":'
check "not an object"          "$E" 400 "${J[@]}" -d '["qa@acme-test.io"]'
check "honeypot bestie_hp"     "$E" 200 "${J[@]}" -d '{"email":"qa.bot@acme-test.io","bestie_hp":"spam llc"}'
check "urlencoded rejected"    "$E" 415 -X POST -H "Content-Type: application/x-www-form-urlencoded" --data-urlencode "email=qa.form@acme-test.io"
check "text/plain rejected"    "$E" 415 -X POST -H "Content-Type: text/plain" -d 'email=qa@acme-test.io'
big=$(head -c 5000 /dev/zero | tr '\0' 'a')
check "oversized (>4KB)"       "$E" 413 "${J[@]}" -d "{\"email\":\"qa@acme-test.io\",\"pad\":\"$big\"}"
check405 "GET not allowed"     "$E"

echo "---- /api/signup"
# Every field the chat sends (SignupData in src/lib/signup-schema.ts). The server derives
# ageConfirmed from birthDate, so it is not sent.
SIGNUP_OK='{"firstName":"qa","email":"qa.signup@acme-test.io","phone":"(617) 555-0100","birthDate":"1996-04-12","gender":"woman","pronouns":"she_her","openToOtherStages":true,"meet":"everyone","neighborhood":"back bay","travel":"transit","tenure":"2_to_5","lifeNow":[],"ageMin":24,"ageMax":34,"bestieTypes":["coffee & brunch ☕"],"interests":["red sox","live music","dogs"],"saturday":"","hangSize":"either","socialBattery":"middle","availability":["weekend_mornings"],"icebreaker":"","smsConsent":true}'
check "valid signup"           "$S" "$SIGNUP_STATUS" "${J[@]}" -d "$SIGNUP_OK"
check "bad phone"              "$S" 400 "${J[@]}" -d "${SIGNUP_OK/(617) 555-0100/555-0100}"
check "unknown neighborhood"   "$S" 400 "${J[@]}" -d "${SIGNUP_OK/back bay/manhattan}"
check "under 18"               "$S" 400 "${J[@]}" -d "${SIGNUP_OK/1996-04-12/2015-04-12}"
check "too few interests"      "$S" 400 "${J[@]}" -d "${SIGNUP_OK/\"red sox\",\"live music\",/}"
check "unknown gender value"   "$S" 400 "${J[@]}" -d "${SIGNUP_OK/\"gender\":\"woman\"/\"gender\":\"robot\"}"
check "no consent"             "$S" 400 "${J[@]}" -d "${SIGNUP_OK/\"smsConsent\":true/\"smsConsent\":false}"
check "empty object"           "$S" 400 "${J[@]}" -d '{}'
check "bad json"               "$S" 400 "${J[@]}" -d '{"email":'
check "honeypot bestie_hp"     "$S" 200 "${J[@]}" -d "${SIGNUP_OK%\}},\"bestie_hp\":\"spam llc\"}"
check "text/plain rejected"    "$S" 415 -X POST -H "Content-Type: text/plain" -d "$SIGNUP_OK"
big=$(head -c 13000 /dev/zero | tr '\0' 'a')
check "oversized (>12KB)"      "$S" 413 "${J[@]}" -d "{\"pad\":\"$big\"}"
check405 "GET not allowed"     "$S"

V="$BASE/api/verify"
# 43 base64url chars: the right shape, but no such token exists.
RANDOM_TOKEN=$(head -c 32 /dev/urandom | base64 | tr '+/' '-_' | tr -d '=\n' | cut -c1-43)

checkbody() { # name url expected_status expected_body_substring curl_args...
  local name="$1" url="$2" want="$3" needle="$4"; shift 4
  local out code body
  next_ip
  out=$(curl -s -w $'\n%{http_code}' -H "X-Forwarded-For: $IP" "$@" "$url")
  code="${out##*$'\n'}"; body="${out%$'\n'*}"
  if [[ "$code" == "$want" ]] && grep -qF -- "$needle" <<<"$body"; then
    pass=$((pass+1)); printf "PASS %-28s %s %s\n" "$name" "$code" "${body:0:120}"
  else fail=$((fail+1)); printf "FAIL %-28s want %s + %s, got %s %s\n" "$name" "$want" "$needle" "$code" "${body:0:200}"; fi
}

echo "---- /api/verify"
checkbody "junk token -> invalid"   "$V" 200 '"status":"invalid"' "${J[@]}" -d '{"token":"nope"}'
checkbody "no token -> invalid"     "$V" 200 '"status":"invalid"' "${J[@]}" -d '{}'
# Well-formed but unknown: 200 invalid with a store, 503 unavailable without one.
check "unknown token"            "$V" "$OK_STATUS" "${J[@]}" -d "{\"token\":\"$RANDOM_TOKEN\"}"
check "bad json"                 "$V" 400 "${J[@]}" -d '{"token":'
check "text/plain rejected"      "$V" 415 -X POST -H "Content-Type: text/plain" -d '{"token":"x"}'
big=$(head -c 1500 /dev/zero | tr '\0' 'a')
check "oversized (>1KB)"         "$V" 413 "${J[@]}" -d "{\"token\":\"$big\"}"
check405 "GET not allowed"       "$V"

echo "---- /api/verify/resend (never a deliverable address)"
checkbody "malformed email"       "$R" "$RESEND_STATUS" "$RESEND_BODY" "${J[@]}" -d '{"email":"nope@"}'
checkbody "missing email"         "$R" "$RESEND_STATUS" "$RESEND_BODY" "${J[@]}" -d '{}'
# A made-up handle finds no submission: same 200, nothing sent (migration 007 resend path).
checkbody "unknown handle"        "$R" "$RESEND_STATUS" "$RESEND_BODY" "${J[@]}" -d "{\"handle\":\"$RANDOM_TOKEN\"}"
long_token=$(head -c 2049 /dev/zero | tr '\0' 't')
checkbody "token over 2048 chars" "$R" "$RESEND_STATUS" "$RESEND_BODY" "${J[@]}" -d "{\"email\":\"nope@\",\"turnstileToken\":\"$long_token\"}"
pad=$(head -c 3500 /dev/zero | tr '\0' 'p')
checkbody "3.5KB body fits"       "$R" "$RESEND_STATUS" "$RESEND_BODY" "${J[@]}" -d "{\"email\":\"nope@\",\"pad\":\"$pad\"}"
checkbody "honeypot bestie_hp"    "$R" 200 '{"ok":true}' "${J[@]}" -d '{"email":"qa.bot@acme-test.io","bestie_hp":"spam llc"}'
check "bad json"                  "$R" 400 "${J[@]}" -d '{"email":'
check "text/plain rejected"       "$R" 415 -X POST -H "Content-Type: text/plain" -d '{"email":"x"}'
big4=$(head -c 5000 /dev/zero | tr '\0' 'a')
check "oversized (>4KB)"          "$R" 413 "${J[@]}" -d "{\"email\":\"$big4\"}"
check405 "GET not allowed"        "$R"

echo "---- /verify page"
next_ip
# New links carry the token in the fragment, which never reaches a server. /verify is static, so
# even an old ?token= link must not see the token anywhere in the HTML.
vh=$(curl -s -D - -o /tmp/verify-page.$$ -H "X-Forwarded-For: $IP" "$BASE/verify?token=$RANDOM_TOKEN" | tr -d '\r')
leaks=$(grep -cF "$RANDOM_TOKEN" /tmp/verify-page.$$)
if head -1 <<<"$vh" | grep -q ' 200' && grep -qi '^referrer-policy: no-referrer$' <<<"$vh" \
  && grep -q 'noindex' /tmp/verify-page.$$ && [[ "$leaks" == "0" ]]; then
  pass=$((pass+1)); echo "PASS /verify 200, no-referrer, noindex, token nowhere in the HTML"
else fail=$((fail+1)); echo "FAIL /verify page: want 200 + Referrer-Policy: no-referrer + noindex + no token in the HTML"; fi
rm -f /tmp/verify-page.$$

echo "---- /api/cron/keepalive"
# 401 when CRON_SECRET is set and the header is missing; 503 cron_unconfigured when it is not set.
check "keepalive no auth"      "$BASE/api/cron/keepalive" "${CRON_NOAUTH_STATUS:-401}"
check "keepalive wrong secret" "$BASE/api/cron/keepalive" "${CRON_NOAUTH_STATUS:-401}" -H "Authorization: Bearer not-the-secret"

echo "---- headers and PII"
next_ip
hdr=$(curl -s -D - -o /dev/null -H "X-Forwarded-For: $IP" "${J[@]}" -d '{"email":"qa@gmail.com"}' "$E" | tr -d '\r' | grep -i '^cache-control:')
if grep -qi 'no-store' <<<"$hdr"; then pass=$((pass+1)); echo "PASS cache-control                 $hdr"
else fail=$((fail+1)); echo "FAIL cache-control                 got: ${hdr:-<none>}"; fi

next_ip
body=$(curl -s -H "X-Forwarded-For: $IP" "${J[@]}" -d '{"email":"qa.echo@gmail.com"}' "$E")
if grep -q 'qa.echo' <<<"$body"; then fail=$((fail+1)); echo "FAIL response echoes the email: $body"
else pass=$((pass+1)); echo "PASS no email echo"; fi

burst() { # name url limit body
  local name="$1" url="$2" limit="$3" data="$4" burst_ip h code retry i
  next_ip; burst_ip="$IP"
  for i in $(seq 1 "$limit"); do
    curl -s -o /dev/null -H "X-Forwarded-For: $burst_ip" "${J[@]}" -d "$data" "$url"
  done
  h=$(curl -s -D - -o /dev/null -H "X-Forwarded-For: $burst_ip" "${J[@]}" -d "$data" "$url" | tr -d '\r')
  code=$(head -1 <<<"$h" | awk '{print $2}')
  retry=$(grep -i '^retry-after:' <<<"$h")
  if [[ "$code" == "429" && -n "$retry" ]]; then pass=$((pass+1)); echo "PASS $name 429 on request $((limit+1)), $retry"
  else fail=$((fail+1)); echo "FAIL $name want 429 + Retry-After on request $((limit+1)), got ${code:-none}"; fi
}

echo "---- rate limits (one dedicated IP per burst)"
# enroll counts before validation, so malformed emails trip it without storing anything.
burst "enroll burst (5/min)" "$E" 5 '{"email":"nope@"}'
# signup only counts valid bodies; with a store configured this writes 3 rows for qa.rl@acme-test.io.
burst "signup burst (3/min)" "$S" 3 "${SIGNUP_OK/qa.signup/qa.rl}"
# Junk tokens and malformed emails count too, and neither touches the store or sends mail.
burst "verify burst (10/min)" "$V" 10 '{"token":"nope"}'
burst "resend burst (3/min)" "$R" 3 '{"email":"nope@"}'

echo "---- $pass passed, $fail failed ($BASE)"
[[ $fail == 0 ]]
