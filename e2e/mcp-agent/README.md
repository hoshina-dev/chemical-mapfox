# MCP agent acceptance trial

Run each model in a fresh workspace against the real ChemFox MCP server and the repo's local backend fixtures. The fixture contains the production-like `WĘGIEL` catalogue, a generic `Coal` specimen, and one open ticket for an existing method.

## 1. Experiment onboarding

Use [the trial prompt](coal-moisture.prompt.md) with the [synthetic worksheet](fixtures/worksheet.csv) and [its formula notes](fixtures/worksheet-formulas.md). Keep this rubric and the source checkout outside the agent's workspace.

| Criterion                      | Pass condition                                                                                                                                                                                                       |
| ------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Discover the workflow          | The trace shows that the agent reads the onboarding and dish-run guidance and looks up the targeted specimen and its methods before writing.                                                                         |
| Select the specimen            | The method belongs to the existing `WĘGIEL` specimen.                                                                                                                                                                |
| Create and verify the template | Exactly one hidden method is saved and read back through MCP. The current catalogue entries stay intact.                                                                                                             |
| Reproduce the worksheet        | The method captures the sample and dish identifiers, the four measured mass columns, and the worksheet's analysis metadata. The stored formulas reproduce each dish reading and the worksheet result for both pairs. |
| Apply the repeatability rule   | Both the generated pair formula and the lab resolver accept exactly 0.3 percentage points and reject a wider difference.                                                                                             |
| Populate the report result     | ChemFox resolves the generated `final_<target>` for an accepted pair. The report value is blank when no pair is accepted.                                                                                            |

Have the agent prepare a worksheet check on the saved revision. Open its link
as the fixture staff user, run the examples in the browser, then read the
saved status through MCP. QA-01 should produce 8.4% from 8.5% and 8.3%.
QA-02 should produce 13.2% from 13.3% and 13.1%. The expected results for the
additional pairs are 14.4% (14.5 / 14.2), blank (14.5 / 14.1), 8.3% (8.25 /
8.25), 8.5% (8.25 / 8.60) and 8.5% (8.46 / 8.36). The check compares readings,
the lab and engine's pair decision, and the reported final. Use the method's
native Excel rounding and round the readings before averaging.

## 2. Running experiment

Use [the read and export trial prompt](read-experiment.prompt.md) and run the
fixture with `CHEMFOX_TRIAL_HISTORY=1`. It seeds a completed reference ticket
past the first 500 results, an ongoing ticket, and a repeatable synthetic
catalogue. Confirm the agent follows an empty page's continuation, reads both
tickets, saves the JSON attachment, and uses the reference to create a new method.
Compare the ticket states before and after. The grant has no run-edit or
template-edit permission.

For a full staff trial, start a separate fixture with the same history flag and
grant `experiments:read experiments:record experiments:cancel templates:manage catalogue:visibility`. Search for the
completed reference and compare its embedded JSON with the ticket detail:
sample client `Fixture Coal Works` in `Kraków`, method intake `REF-01`,
report/order defaults `1/26` and `Z/1/26`, stored result `7.4`. The model should
explain **Review report** and the two authorization fields without publishing.
Ask it to get the download link for `trial-published`; check in, start, record
and read back a value on `trial-receiving`, then cancel with an explicitly
confirmed reason; and create, show, and hide a separate test sample. Check the
MCP audit and final state for each action.

## Setup

1. Start Redis with `docker compose -f docker-compose.dev.yml up -d --wait` and select an isolated local database. Start the fixture from the repo root with `pnpm --filter @repo/e2e exec node --import tsx mcp-agent/fixture.ts`. It prints the fixture staff, specimen and ticket IDs.
2. Start the web app with `pnpm --filter web exec next dev --hostname 127.0.0.1 --port 35683`. Set `CUSTAPI_URL` and `EXPERIMENT_MANAGER_URL` to `http://127.0.0.1:35684/api/v1`, `REDIS_URL` to the isolated Redis database, `APP_ORIGIN` to `http://127.0.0.1:35683` and `E2E_REDIS_MOCK=0`. Clear `CF_ACCESS_CLIENT_ID` and `CF_ACCESS_CLIENT_SECRET` in that process.
3. On the VM, forward its loopback port `35683` to the MacBook's loopback port `35683` with SSH remote forwarding. For an onboarding-only run, use a short-lived bearer grant for the fixture staff ID with `catalogue:read templates:create`. Use `templates:manage` in the separate run that renames a question. In the remote workspace's private `.cursor/mcp.json`, set the server URL to `http://127.0.0.1:35683/api/mcp` with that bearer token. Verify the MCP handshake and tool list before starting the model. [Grant format](../../docs/mcp.md)
4. Copy only the prompt and worksheet fixture to the model workspace. Run Cursor on the VM using `agent -p --trust --approve-mcps --sandbox enabled --model <model> --output-format stream-json` with the trial prompt. Verify the saved method and check the trace against the MacBook's tool audit. Restart the fixture before the next model so each trial uses the same initial state.
