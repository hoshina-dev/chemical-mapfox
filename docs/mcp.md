# MCP connector for lab staff

Lab staff can use the lab workspace from **Claude (claude.ai)** or **ChatGPT**
by adding this site as a custom connector. The connector is a remote MCP
server inside `apps/web`; each staff member signs in as themselves through a
built-in OAuth 2.1 authorization server, so every action is attributed to a
real person and loses access exactly when their session would.

Only mapfox **admins** (app role `technician`) can connect. Clients see a
"staff only" page on the consent screen.

## Scopes

Defined in `lib/oauth/scopes.ts`. A new connection starts on **View catalogue**
with every optional permission unchecked. When the client omits a scope, the
consent screen offers every choice. The assistant sees tools supported by its
effective grant and can read its permission summary in `staff/ai-assistants`.
**Settings → Connected apps** shows that grant alongside its connection ID.

| Permission | Scope | Access |
|---|---|---|
| View catalogue | `catalogue:read` | Samples, method templates and help guides |
| Create hidden entries | `templates:create` | View the catalogue and add hidden samples and methods |
| Manage existing entries | `templates:manage` | Create hidden samples and methods and revise existing method templates |
| View experiment records | `experiments:read` | History, requester details, submitted intake, lab values, results, JSON exports and published reports |
| Record measurements | `experiments:record` | Check in samples, start methods and save lab values |
| Cancel tickets | `experiments:cancel` | Cancel an open ticket with a reason |
| Change public catalogue visibility | `catalogue:visibility` | Show or hide samples and methods on the public catalogue |

The first three rows are catalogue levels. Choose **Create hidden entries**
alone for spreadsheet onboarding. Method onboarding creates a reusable
template. Clients submit experiment requests through the catalogue in the browser.
**Record measurements** and **Cancel tickets** can use known ticket IDs. Add
**View experiment records** if the assistant also needs to find tickets or read
their details. The catalogue tools expose blank questionnaires. With experiment
read access, they also show the configured blank report PDF and whether a
method has a report row. Public catalogue visibility access shows only whether
a method has a report row, since that determines whether it can be shown.

Existing `staff` grants retain full access. In older grants,
`experiments:write` maps to experiment viewing, recording and cancellation.
`templates:write` maps to experiment viewing, managing entries and changing
public visibility. Existing explicit experiment-read and hidden-creation
permissions are retained. Disconnect and reconnect to choose narrower access.

## Endpoints

| Path | Purpose |
|---|---|
| `POST /api/mcp` | MCP Streamable HTTP. Tool calls are stateless JSON responses |
| `GET /api/mcp` | Standalone SSE stream Cursor opens after initialize. No notifications are sent on it |
| `GET /api/mcp/experiments/{contextId}/data` | Download experimental data as JSON using the same staff MCP bearer token |
| `DELETE /api/mcp` | 405. Stateless mode never issues a session id |
| `GET /.well-known/oauth-protected-resource[/api/mcp]` | RFC 9728 resource metadata |
| `GET /.well-known/oauth-authorization-server` | RFC 8414 server metadata |
| `POST /oauth/register` | RFC 7591 dynamic client registration (public clients) |
| `GET /oauth/authorize` | Consent screen (page; requires sign-in, admin only) |
| `POST /oauth/authorize/decision` | Consent form target; same-origin only, answers 303 to the client |
| `POST /oauth/token` | `authorization_code` (PKCE S256 required) and `refresh_token` |
| `POST /oauth/revoke` | RFC 7009 revocation |

The machine endpoints are excluded from `proxy.ts`; `/oauth/authorize` is a
normal page, and signed-out visitors go through `/login?next=…` (only
`/oauth/authorize` is accepted as `next`, see `lib/auth/returnTo.ts`).

## Tokens and revocation

State lives in Redis next to sessions (`lib/oauth/store.ts`); tokens are
stored only as SHA-256 hashes.

| Key | Value | TTL |
|---|---|---|
| `oauth:client:{id}` | registered client | 30 days, renewed on each token issue |
| `oauth:code:{hash}` | auth code (client, redirect, PKCE challenge, user) | 60 s, single use |
| `oauth:grant:{id}` | one user's connection to one client | 30 days idle, 90 days absolute |
| `oauth:at:{hash}` | access token → grant | 1 hour |
| `oauth:rt:{hash}` | refresh token → grant | 30 days |
| `user:{userId}:grants` | that user's grant ids | renewed with grants |

- Refresh tokens rotate. Presenting an already-rotated one revokes the grant.
- Every token resolves through its grant, so deleting the grant kills all of
  them at once.
- The role is re-read from custapi at most every 60 s, shared with sessions
  (`lib/auth/userRefresh.ts`). A non-admin token gets 403.
- `revokeUserSessions` also revokes grants: **Sign out on all devices**, a
  password change and custapi reporting the user gone all disconnect the apps.
- Staff can see and disconnect apps in **Settings → Connected apps**.

Registration accepts any HTTPS redirect URI (plus loopback HTTP for local
tools). Hosts other than `claude.ai` and `chatgpt.com` get a warning on the
consent screen rather than a rejection.

## Tools

Defined in `lib/mcp/server.ts`; every call is logged (`op: "mcp.tool"`) with
the user, client and ticket id.

The connector reads and writes through Experiment Manager. Staff finish methods
and run calculations in the browser. Once all methods are finished, **Review
report** opens the report header and PDF preview. Staff fill in **Authorized
by** and **Role** before publishing the first report, which closes the ticket.
For an already published report, use **Update report**. Cancelling an open
ticket requires confirmation and a reason.

| Tool | Notes |
|---|---|
| `list_experiments` | paginated history, filter by status / text |
| `get_experiment` | ticket, requester, sample intake, default report and order numbers, and the selected method's intake, lab values and calculations |
| `export_experiment_data` | JSON attachment and bearer-authenticated URL, with ticket-level data and either all methods or one selected method |
| `get_report_download_url` | staff download link for a published report |
| `list_samples` / `list_templates` / `get_template` | catalogue and method forms or formulas; pass `sampleId` to `list_samples` for the current sample-wide client form; `inReport` marks a method the report prints a row for |
| `check_in_sample` / `start_experiment` | REQUESTED → RECEIVED; one method PENDING → IN_PROGRESS |
| `record_lab_values` | lab-form values of a started method, validated, all-or-nothing, live in the editor |
| `cancel_ticket` | cancel an open ticket with a reason |
| `create_sample` / `onboard_template` | create or revise a method; structured dish runs generate their comparison and reported formulas before validation |
| `rename_template_question` | change one question label by template ID, question ID and the revision from `get_template`; a stale revision requires reading the method again |
| `prepare_worksheet_verification` / `get_worksheet_verification` | prepare inputs and expected worksheet results, then read the browser's comparison for that saved revision |
| `set_catalogue_visibility` | show or hide a sample or method; experiment-manager refuses a method without a report row |
| `list_docs` / `read_doc` | the site's staff and client guides, plus a question-type reference |

The docs tools (`lib/mcp/docs.ts`) render the same `docs.staff.*` /
`docs.client.*` copy as `/internal/docs` and `/experiment/docs`, in English,
with a link to each page. A new guide in `lib/docs/nav.ts` shows up there
without changes. For methods with repeated measurements, `staff/dish-runs`
shows the accepted JSON for a dish group, tolerance rules, and report targets.
The saved template exposes generated `accepted_pair` and `final_<target>`
calculations through `get_template`. The save response reports `saved: true`,
`validation: "static"` and `worksheetVerification: "not-run"`. For an Excel
worksheet that rounds the readings before averaging, configure
`rounding: "excel"` and `roundBeforeAveraging: true` in `labForm.dishRun`.
Set `decimals` on the tolerance rule for each reported target. Use the generated
final as the report result.

Use `prepare_worksheet_verification` with one or more named examples, their
form values, the expected readings by rule target, `accept` or `repeat`, and
the expected results by `final_<target>` name. Use `null` for finals in repeat
cases. The signed-in staff member who created the check can open its link and
run it in the isolated browser engine within one hour. The status tool reports
the expected and actual values, including the lab and engine's accepted pair.
It returns `verified` when every example matches the saved revision, `mismatch`
when a comparison fails, and `stale` after the method changes.

To read the full history, pass each `nextOffset` back as `offset` with the same
filters until it is null. A text search can return an empty page with a
continuation. The listing returns `total` when the count is known from the page.
It is ordered by latest update, so concurrent updates can move tickets between
pages.

Both experiment reads include `sampleIntake` (the saved sample-wide form and
its answers, or `null` for older tickets) separately from each method's
`clientIntake`. `ticketNumbers` contains the ticket's default `reportNumber`
and `orderNumber`, not any overrides entered in the published report header.
Staff edit the current sample form in **Onboarding → sample → Edit client
form**; that does not change prior requests.

The export includes live lab values when available, the saved method
configuration, and recorded calculation results. Use the embedded MCP
resource as a JSON file or make a GET to the download URL with the same
`Authorization: Bearer ...` header. Add `?experimentId=...` to export one method.

## Trying it locally

The [MCP acceptance suite](../e2e/features/mcp/mcp-connector.feature) runs with
stub backends. For a manual check with MCP Inspector:

1. Follow the [local app setup](../README.md#getting-started) and point
   `CUSTAPI_URL` and `EXPERIMENT_MANAGER_URL` at your development backends.
2. Run the MCP Inspector: `npx @modelcontextprotocol/inspector`, choose
   *Streamable HTTP*, URL `http://localhost:3000/api/mcp`, and use
   *Open Auth Settings → Quick OAuth Flow*. Sign in as a staff account and
   allow access (localhost isn't Claude or ChatGPT, so expect the warning).
3. List tools and call `list_experiments`.

## Connecting Claude or ChatGPT

Both connect from their own cloud, so the site needs a **public HTTPS URL**.
For a trial, a Cloudflare quick tunnel works:
`cloudflared tunnel --url http://localhost:3000`, then set `APP_ORIGIN` to the
tunnel URL so the OAuth issuer and resource URLs match.

- **Claude:** Settings → Connectors → Add custom connector →
  `https://<host>/api/mcp`. On Team/Enterprise an owner adds it for the org.
- **ChatGPT:** enable Developer mode, then Settings → Apps → Create, with the
  same URL and OAuth. On Business/Enterprise an admin publishes it.

Plan names and menus change; check each vendor's current docs. Prefer plans
that exclude conversations from training, since experiment data is client
data.
