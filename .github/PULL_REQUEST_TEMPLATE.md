## Summary
- Linear Issue: `GAN-`
- Target Branch: `staging` / `main`

## Verification Checklist
- [ ] Strict public-only boundary verified (`python3 scripts/audit_public_only.py`) — zero Biodesign DB / PII / private emails
- [ ] `gitleaks` clean — zero secrets or `.env*` files included
- [ ] SQL migrations tested on `asu_research_atlas_staging` (if DB touched)
- [ ] `npm run lint && npm run typecheck && npm test && npm run build` green
- [ ] Cloudflare Worker `npm run typecheck && npm test` green (if Worker touched)
- [ ] Linear ticket updated with commit link and benchmark/screenshot evidence
