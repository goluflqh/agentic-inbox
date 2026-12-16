# Mail Domain Onboarding Runbook

This runbook adds a domain to the live Agentic Inbox without guessing about DNS ownership or replacing working website/mail records.

## Fixed architecture

- Live repository: `D:\mail-domain`
- Inbox: `https://inbox.quanghuylee.cyou`
- Worker: `agentic-inbox`
- Inbound: Cloudflare Email Routing catch-all -> `agentic-inbox`
- Outbound: selected per sender domain with `OUTBOUND_PROVIDER_BY_DOMAIN`
- Resend is sending-only. Keep Resend Receiving disabled.

## Express 1-Shot Autopilot Mode (Zero-Prompt)

When the user provides `(1) domain`, `(2) registrar/web portal`, and `(3) Edge remote debugging enabled` (asking for full automation):

- **Do NOT pause to ask** for mailbox name, display name, parking A/AAAA, or provider unless a genuine blocker/missing credential occurs:
  - **Mailbox default:** create `hello@<domain>` (Display Name derived from the domain; catch-all auto-creates any other `@<domain>` address on inbound).
  - **Website A/AAAA rule:** inspect HTTP response first. Preserve real website `A`/`AAAA`/`CNAME` records (DNS-only); skip registrar parking pages (e.g. NicNames default parking `159.203.143.218`).
  - **Outbound provider auto-selection:** check configured local keys (`RESEND_API_KEY`, `RESEND_API_KEY_2`, `RESEND_API_KEY_3`...) and Resend domain quota (`GET /domains`); select the first slot with capacity (`resend`, `resend2`, `resend3`...) or fall back to `smtp2go` / `brevo` if `SMTP2GO_API_KEY` / `BREVO_API_KEY` is configured.
- **Execution order (minimize deploys & tool calls, ~2-3 min total):**
  1. Run `scripts/cf-preflight.ps1` + DoH DNS snapshot + `cf zones create --name <domain> --type full` (gets assigned Cloudflare NS immediately).
  2. Start `realbrowser-keepalive.ps1` once, batch registrar NS update via `node realbrowser.mjs` directly (for GNAME, open `https://www.gname.com/user/iframe#/domain_info/ym=<domain>` directly to skip iframe probing; for **Yunamo**, create the Cloudflare zone + add at least one apex `@` DNS record in Cloudflare and wait 1–2 min until Cloudflare's assigned NS like `apollo.ns.cloudflare.com` answers before clicking `Save nameservers` on Yunamo so Yunamo's NXDOMAIN pre-check activates on the first try), and close the registrar tab.
  3. Pick provider: use `-Provider cloudflare` immediately for inbound-only requests or free public suffixes blocked by Resend (e.g. `.eu.cc`); otherwise pick the first Resend slot with quota (`resend`, `resend2`...) or `smtp2go`.
  4. Run **one** `add-mail-domain.ps1` command with `-ProvisionCloudflare -WaitForActive -VerifyPublicDns -FastDeploy -VerifyInbound` (plus `-ProvisionResend` when outbound Resend is enabled). `-FastDeploy` patches `DOMAINS`/`OUTBOUND_PROVIDER_BY_DOMAIN` into the existing `build/server/wrangler.json` and deploys in ~15s when `app/` & `workers/` are unchanged (auto-falling back to full `typecheck + build` if any source file changed), and `-WaitForActive` polls every 8s.
  5. Confirm the landed inbound test email at exact route `https://inbox.quanghuylee.cyou/mailbox/hello@<domain>/emails/inbox` (catch-all auto-creates `hello@<domain>`; All Mail is `/all/emails/inbox`).
  6. **Record domain & expiry in KeepSub (`https://keepsub.quanghuylee.cyou`, ~3s via API):** while `realbrowser-keepalive` is still open on `edge:Default`, open one tab on `https://keepsub.quanghuylee.cyou/` and call same-origin `POST /api/subscriptions/trials` (`serviceName=<Registrar>`, `account.label=<domain>`, `startDate`, `trialDurationCount=1`, `trialDurationUnit="year"`, `trialEnd`) + `POST /api/services/group-label` (`groupLabel="Domain"` if not yet assigned), then close agent tabs and kill keepalive. Do not click through the UI form field-by-field.

## Inputs to establish first

Record these before changing anything:

- Domain
- Desired mailbox and display name
- Required API keys & preflight check (UPFRONT):
  - Run `powershell -ExecutionPolicy Bypass -File scripts/cf-preflight.ps1` (read-only) first to verify `cf`, `npx wrangler`, `RESEND_API_KEY` presence, auth source (`cf auth whoami`), accessible zones, and token capabilities (`Zone:Read`, `Zone:Edit`, `DNS:Read/Edit`, `Email Routing Rules:Read`, `Email Routing Settings:Read`, `Workers:Read`, `User Details:Read`).
  - `CLOUDFLARE_API_TOKEN` (must include `Account Settings:Read`, `Workers Scripts:Edit`, `Zone:Edit`, `DNS:Edit`, `Email Routing Rules:Edit`, `Email Routing Settings:Read`, `User Details:Read` for full `cf` + `wrangler` automation; note that `CLOUDFLARE_API_TOKEN` env var overrides `cf auth login`)
  - Outbound API key: `RESEND_API_KEY` or `SMTP2GO_API_KEY`
  - **Rule**: If any key is missing or lacks required permissions, alert the user immediately at step 1 so they can provide/update it, enabling 100% automated API execution without manual dashboard intervention.
  - Workspace automation skill: `.agents/skills/cf-domain-autopilot/SKILL.md` documents the 1-shot `cf` CLI + Wrangler domain automation workflow.
- Current authoritative nameservers
- Current website A/AAAA/CNAME records and HTTP status
- Existing MX, SPF, DKIM, DMARC, CAA, and DNSSEC/DS records
- Cloudflare zone/account ownership
- Outbound provider (`resend`, `smtp2go`, `brevo`, or `cloudflare`)

Never infer that a domain is already on Cloudflare from its registrar or website host. Query the public authoritative DNS.

## Choose exactly one path

### Path A: domain is already active on Cloudflare

Use this path only when the public authoritative nameservers are Cloudflare and the zone is accessible in the intended account.

1. Snapshot public DNS and verify the website before making changes.
2. Confirm the Cloudflare zone is `Active`.
3. Enable Cloudflare Email Routing.
4. Review the generated mail DNS records. Do not overwrite unrelated existing MX or SPF records without an explicit migration decision.
5. Configure the catch-all rule:
   - Matcher: all addresses
   - Action: Send to Worker
   - Worker: `agentic-inbox`
   - Enabled: yes
6. Add the domain to Worker configuration (and optionally provision Cloudflare DNS / Email Routing / Resend via `cf` CLI):

   ```powershell
   # Local config only:
   npm run domain:add -- example.com -Provider resend -Scenario Cloudflare

   # Dry-run full Cloudflare + Resend automation + public DNS check via cf CLI:
   npm run domain:add -- example.com -Provider resend -Scenario Cloudflare -ProvisionCloudflare -CreateZoneIfMissing -ProvisionResend -VerifyPublicDns -DryRun

   # Live Cloudflare + Resend automation + public DNS check + Worker deploy:
   npm run domain:add -- example.com -Provider resend -Scenario Cloudflare -ProvisionCloudflare -CreateZoneIfMissing -ProvisionResend -VerifyPublicDns -Deploy
   ```

7. Update the production Worker variables to match `wrangler.jsonc`, then deploy. If the Wrangler token lacks permission, use the authenticated Cloudflare Dashboard and verify the live values afterward.
8. Create the requested mailbox in Agentic Inbox.
9. Configure and verify the outbound provider.
10. Run inbound, outbound, DNS, and website verification from the final checklist.

### Path B: domain is still managed at a registrar or another DNS provider

This path includes the extra DNS migration used for `minhhongdanang.page`.

1. Snapshot the current authoritative DNS:
   - A, AAAA, CNAME
   - MX
   - TXT, especially SPF and site verification
   - DKIM and DMARC
   - CAA
   - NS and SOA
   - DNSSEC/DS at the registrar
2. Verify the website and record its current HTTP status and origin IP.
3. Create the Cloudflare zone without changing nameservers yet.
4. Copy all required records into Cloudflare.
   - Keep website records **DNS only** unless proxying is explicitly requested and tested.
   - Preserve site-verification TXT records.
   - Preserve existing mail records until a migration decision is made.
5. Compare the Cloudflare record set with the snapshot. Stop if any production record is missing or ambiguous.
6. Check DNSSEC. Remove or replace stale DS records before nameserver cutover when required by the registrar/Cloudflare instructions.
7. Show the exact old and new nameservers and obtain explicit approval for the registrar change.
8. Change nameservers at the registrar.
9. Wait until Cloudflare reports the zone `Active`, then verify publicly:
   - NS resolves to the assigned Cloudflare nameservers.
   - Website A/AAAA/CNAME still resolves to the original destination.
   - Website returns the expected HTTP response.
10. Only after the website verification passes, continue with Path A from Email Routing onward:

   ```powershell
   npm run domain:add -- example.com -Provider resend -Scenario Registrar
   ```

## Outbound provider rules

### Resend

- Add the domain as a sending domain.
- Prefer Resend's generated sending/bounce subdomain records.
- Add the exact DKIM and CNAME/TXT records shown by Resend.
- Keep Resend Receiving disabled.
- Do not replace Cloudflare Email Routing root MX records.
- Do not create a second SPF TXT record at the same hostname. Merge only when the provider explicitly requires the same hostname and the result remains one valid SPF record.
- Add DMARC if absent. Initial monitoring policy:

  ```text
  _dmarc TXT v=DMARC1; p=none;
  ```

- Treat outbound as pending until Resend reports `Verified`.

### SMTP2GO or Brevo

- Verify the sending domain/sender in the provider dashboard.
- Add only the provider's exact DNS records.
- Store API keys as Worker secrets, never in Git.
- Confirm the production secret exists before mapping a domain to the provider.

### Cloudflare Email Sending

- Confirm the account and sender are eligible for the Email Sending binding.
- Keep the `EMAIL` binding configured.
- Do not map a domain to `cloudflare` until a real send succeeds.

## Production configuration

`DOMAINS` and `OUTBOUND_PROVIDER_BY_DOMAIN` must agree in both places:

1. `wrangler.jsonc`
2. Live Worker production variables

The helper script updates `wrangler.jsonc` when run without `-DryRun`, and optionally provisions Cloudflare zones/DNS/Email Routing (`-ProvisionCloudflare`, `-CreateZoneIfMissing`), Resend domains (`-ProvisionResend`), public DNS checks (`-VerifyPublicDns`), and Worker deploys (`-Deploy`). Use `-DryRun` to validate without mutating `wrangler.jsonc` or live resources.

## Final verification checklist

Run every check; do not declare completion from dashboard state alone.

1. Run `powershell -ExecutionPolicy Bypass -File scripts/cf-preflight.ps1` and `powershell -ExecutionPolicy Bypass -File scripts/test-domain-automation.ps1` to validate tooling, script syntax, and `-DryRun` flows.
2. Public NS is expected (also checkable with `scripts/add-mail-domain.ps1 -VerifyPublicDns`).
2. Website records still resolve to the expected origin.
3. Website returns the expected HTTP status.
4. Cloudflare Email Routing MX/SPF/DKIM are public.
5. Catch-all is enabled and points to `agentic-inbox`.
6. Live Worker variables include the new domain and outbound mapping.
7. Agentic Inbox lists the domain and requested mailbox.
8. Send an external inbound message to the mailbox and confirm it appears.
9. Wait for the outbound provider to report verified.
10. Send a message from the new mailbox to an external inbox.
11. Inspect received headers for SPF, DKIM, and DMARC results.
12. Run:

    ```powershell
    npm run typecheck
    npm run build
    git diff --check
    ```

## Failure and safety rules

- Never request or display account passwords, API keys, cookies, or browser storage.
- Prefer user-completed authentication and an already authenticated dashboard session.
- Do not change nameservers before copying and comparing production DNS.
- Do not enable Cloudflare proxy for an existing VPS website unless explicitly requested.
- Do not replace working MX/SPF records by assumption.
- When an API token lacks permission, use the dashboard and verify the resulting live state.
- Preserve unrelated worktree changes. Do not stage or push browser captures, `.agent/`, `.playwright-cli/`, secrets, or session checkpoints.
