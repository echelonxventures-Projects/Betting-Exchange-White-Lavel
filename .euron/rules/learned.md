<!-- Written by Euron Code after each task. It is rewritten automatically: put your own rules in
     another file in .euron/rules/. -->

# Learned in this project

- Tests: `cd /Users/bipin/Desktop/betting-exchange-white-label && npm test 2>&1` works here (passed 3x, last 2026-12-19). Use it to verify changes.
- Tests: `export DATABASE_URL="postgresql://betx:betx_dev@localhost:5432/betx_test?schema=public" && npm test 2>&1 | grep -E "(✔|…` works here (passed 3x, last 2026-12-19). Use it to verify changes.
- Lint / type check: `cd /Users/bipin/Desktop/Projects/matka && timeout 90 pnpm typecheck 2>&1 | tail -20; echo "exit=$?"` works here (passed 1x, last 2026-12-19). Use it to verify changes.
- Lint / type check: `cd /Users/bipin/Desktop/betting-exchange-white-label && (cd apps/api && npx tsc -p tsconfig.json --noEmit) && cd apps/a…` works here (passed 1x, last 2026-12-19). Use it to verify changes.
- Build: `npm run build 2>&1 | tail -10` works here (passed 3x, last 2026-12-19). Use it to verify changes.
- Build: `cd /Users/bipin/Desktop/betting-exchange-white-label && npm run build 2>&1` works here (passed 2x, last 2026-12-19). Use it to verify changes.

## Security (Euron Code's quick scan, .euron/security/assessment.md)
- This code base has had: hard-coded password or secret (SEC004). Move the value to an environment variable or secret manager; never commit real credentials. Do not add more; fix the existing ones when you touch those files.
- This code base has had: math.random() used for a secret (SEC061). Use crypto.randomBytes / crypto.randomUUID / secrets for tokens, OTPs and IDs. Do not add more; fix the existing ones when you touch those files.
