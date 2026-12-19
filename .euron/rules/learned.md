<!-- Written by Euron Code after each task. It is rewritten automatically: put your own rules in
     another file in .euron/rules/. -->

# Learned in this project

- Tests: `cd /Users/bipin/Desktop/betting-exchange-white-label && npm run typecheck 2>&1 | grep -cE "error TS"; npm test 2>&1 | g…` works here (passed 1x, last 2026-12-19). Use it to verify changes.
- Tests: `cd /Users/bipin/Desktop/betting-exchange-white-label && npm test && echo "EXIT_CODE=$?"` works here (passed 1x, last 2026-12-19). Use it to verify changes.
- Lint / type check: `cd /Users/bipin/Desktop/Projects/matka && timeout 90 pnpm typecheck 2>&1 | tail -20; echo "exit=$?"` works here (passed 1x, last 2026-12-19). Use it to verify changes.
- Lint / type check: `cd /Users/bipin/Desktop/betting-exchange-white-label && npm install 2>&1 | tail -2 && createdb -O betx betx_test 2>/dev…` works here (passed 1x, last 2026-12-19). Use it to verify changes.
- Build: `cd /Users/bipin/Desktop/betting-exchange-white-label && npm run build 2>&1 | grep -E "error|Error" | head -5; echo "BUI…` works here (passed 1x, last 2026-12-19). Use it to verify changes.
- Build: `cd /Users/bipin/Desktop/betting-exchange-white-label && npm run build 2>&1; echo "BUILD_EXIT=$?"` works here (passed 1x, last 2026-12-19). Use it to verify changes.

## Security (Euron Code's quick scan, .euron/security/assessment.md)
- This code base has had: hard-coded password or secret (SEC004). Move the value to an environment variable or secret manager; never commit real credentials. Do not add more; fix the existing ones when you touch those files.
