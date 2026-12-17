Feature: MCP connector for lab staff
  Lab staff connect an AI assistant to the lab workspace through the built-in
  OAuth 2.1 server. Discovery needs no session; only admins can approve
  consent. After tokens are issued, MCP tools act on the same experiment
  tickets as the staff workspace.

  Background:
    Given the following users exist:
      | name         | email              | password    | role  |
      | Casey Client | client@example.com | password123 | user  |
      | Avery Admin  | admin@example.com  | password123 | admin |

  Scenario: Unauthenticated MCP discovery advertises PKCE S256 and registration
    When I POST "/api/mcp" without a bearer token
    Then the HTTP response status is 401
    And the WWW-Authenticate header points at the protected-resource metadata
    When I GET the protected-resource metadata from that challenge
    Then the metadata document is JSON reachable without a session
    And it advertises this origin as the authorization server
    When I GET "/.well-known/oauth-authorization-server" without a session
    Then the authorization server metadata advertises S256 and the registration endpoint

  Scenario: A lab-staff admin completes the connect flow and uses MCP tools
    Given a coal ticket "ctx-mcp-coal" was requested by "client@example.com" for "Coal Works"
    And I register an MCP client named "Claude" with redirect URI "https://claude.ai/api/mcp/auth_callback"
    And I am not signed in
    When I open the OAuth authorize page for "Claude"
    Then I should be on the login page
    When I sign in on this page with email "admin@example.com" and password "password123"
    Then I should be on the OAuth consent page
    When I choose "Manage existing entries" on the OAuth consent page
    And I tick "View experiment records" on the OAuth consent page
    And I tick "Record measurements" on the OAuth consent page
    And I tick "Cancel tickets" on the OAuth consent page
    And I tick "Change public catalogue visibility" on the OAuth consent page
    And I allow OAuth access
    And I exchange the authorization code for tokens
    Then the token response includes an access token and a refresh token
    When I send MCP "initialize"
    And I send MCP "tools/list"
    Then the tool list includes the lab workspace tools
    When I call MCP tool "list_experiments"
    Then the MCP tool result includes experiment "ctx-mcp-coal"
    When I call MCP tool "get_experiment" with context id "ctx-mcp-coal"
    Then MCP shows sample intake for "Coal Works" and default numbers "1/26" and "Z/1/26"
    When I call MCP tool "export_experiment_data" with context id "ctx-mcp-coal"
    Then the MCP export attachment and download both include the same sample intake and default numbers
    When I call MCP tool "check_in_sample" with context id "ctx-mcp-coal"
    Then ticket "ctx-mcp-coal" should be in the "RECEIVED" stage
    When I call MCP tool "cancel_ticket" with context id "ctx-mcp-coal" and reason "Sample damaged"
    Then the MCP tool reports ticket "ctx-mcp-coal" in the "CANCELLED" stage
    And ticket "ctx-mcp-coal" should be in the "CANCELLED" stage

  Scenario: The default connection can view the catalogue only
    Given I register an MCP client named "Claude" with redirect URI "https://claude.ai/api/mcp/auth_callback"
    And I am signed in as "admin@example.com" with password "password123"
    When I open the OAuth authorize page for "Claude"
    And I allow OAuth access
    And I exchange the authorization code for tokens
    Then the token response grants scope "catalogue:read"
    When I send MCP "tools/list"
    Then the tool list includes "list_samples"
    And the tool list includes "read_doc"
    And the tool list does not include "onboard_template"
    And the tool list does not include "list_experiments"

  Scenario: Hidden catalogue onboarding can be approved on its own
    Given I register an MCP client named "Claude" with redirect URI "https://claude.ai/api/mcp/auth_callback"
    And I am signed in as "admin@example.com" with password "password123"
    When I open the OAuth authorize page for "Claude"
    And I choose "Create hidden entries" on the OAuth consent page
    And I allow OAuth access
    And I exchange the authorization code for tokens
    Then the token response grants scope "catalogue:read templates:create"
    When I send MCP "tools/list"
    Then the tool list includes "onboard_template"
    And the tool list includes "read_doc"
    And the tool list does not include "rename_template_question"
    And the tool list does not include "set_catalogue_visibility"
    And the tool list does not include "get_experiment"
    And the tool list does not include "export_experiment_data"
    And the tool list does not include "get_report_download_url"
    And the tool list does not include "record_lab_values"
    And the tool list does not include "cancel_ticket"

  Scenario: Disconnect one of two grants for the same app and host
    Given I register an MCP client named "Claude revocation test" with redirect URI "https://claude.ai/api/mcp/auth_callback"
    And I am signed in as "admin@example.com" with password "password123"
    And I complete the MCP OAuth consent
    And I remember that MCP connection
    When I open the OAuth authorize page for "Claude revocation test"
    And I choose "Create hidden entries" on the OAuth consent page
    And I allow OAuth access
    And I exchange the authorization code for tokens
    And I visit "/settings"
    Then I see two "Claude revocation test" connections with distinct connection IDs
    When I disconnect the "Create hidden entries" grant for "Claude revocation test"
    Then only the original MCP connection can access the server

  Scenario: Staff verify a saved worksheet method in the browser
    Given I register an MCP client named "Claude" with redirect URI "https://claude.ai/api/mcp/auth_callback"
    And I am signed in as "admin@example.com" with password "password123"
    When I open the OAuth authorize page for "Claude"
    And I choose "Manage existing entries" on the OAuth consent page
    And I allow OAuth access
    And I exchange the authorization code for tokens
    And I onboard a moisture worksheet method, rename its equipment field, and prepare verification through MCP
    Then MCP shows the worksheet verification as pending
    When I run worksheet verification in the browser
    Then MCP shows seven matching worksheet examples with the expected report values

  Scenario: A client cannot approve the MCP connector
    Given I register an MCP client named "Claude" with redirect URI "https://claude.ai/api/mcp/auth_callback"
    And I am signed in as "client@example.com" with password "password123"
    When I open the OAuth authorize page for "Claude"
    Then I should see the "Lab staff only" heading
    And I should see "Only lab staff of Harper Analytics can connect AI assistants."
    And I should not be able to allow OAuth access

  Scenario: Cancelling consent redirects with access_denied
    Given I register an MCP client named "Claude" with redirect URI "https://claude.ai/api/mcp/auth_callback"
    And I am signed in as "admin@example.com" with password "password123"
    When I open the OAuth authorize page for "Claude"
    And I cancel OAuth access
    Then the OAuth callback has error "access_denied" and the original state

  Scenario: Refresh tokens rotate and the previous one is rejected
    Given I register an MCP client named "Claude" with redirect URI "https://claude.ai/api/mcp/auth_callback"
    And I am signed in as "admin@example.com" with password "password123"
    And I complete the MCP OAuth consent
    When I exchange the refresh token
    Then the new access token can call the MCP server
    When I reuse the previous refresh token
    Then the token endpoint rejects it with "invalid_grant"

  Scenario: An unknown redirect host is warned about, but Claude is not
    Given I register an MCP client named "Sketchy App" with redirect URI "https://sketchy.example/callback"
    And I register an MCP client named "Claude" with redirect URI "https://claude.ai/api/mcp/auth_callback"
    And I am signed in as "admin@example.com" with password "password123"
    When I open the OAuth authorize page for "Sketchy App"
    Then I should see "This app isn't Claude or ChatGPT"
    When I open the OAuth authorize page for "Claude"
    Then I should be on the OAuth consent page
    And the unknown-app warning should not be shown
