// Content of the Kelta Next section (/kn/). Every claim here comes from the kn-dev
// repository (kelta-io/kn-dev): counts from kn-core's seeded metadata package
// (kn-core/metadata/system/), names from the crates and module manifests, status
// from ROADMAP.md and specs/<phase>/README.md. Keep it honest: when kn-dev changes,
// re-read the source named on each entry and update the entry, never the other way.

export interface Capability {
  title: string;
  icon: string;
  summary: string;
  items: string[];
  /** Where in kn-dev the claim is verified. */
  source: string;
}

export const knOneLiner =
  'Kelta, rebuilt as a small Rust core plus modules — where every route, view, setting and catalog is runtime metadata.';

export const knIntro =
  'Kelta Next is a rewrite of the Kelta platform: a Rust core for collections, storage, flows, approvals and permissions, with identity, the edge, email, files, MCP and observability as modules on one protocol. It is built in parallel to today\'s Kelta, which keeps running production until the new stack passes its acceptance suite end to end.';

/** Counted from kn-core/metadata/system/ (records/*.json, platform/*.json). */
export const knStats = [
  { value: '28', label: 'Field types in the catalog', source: 'records/field-types.json' },
  { value: '175', label: 'UI catalog components', source: 'records/components.json' },
  { value: '124', label: 'Typed event types', source: 'records/event-types.json' },
  { value: '402', label: 'Runtime setting definitions', source: 'platform/setting-definitions.json' },
];

export const knHighlights: Capability[] = [
  {
    title: 'Everything is metadata',
    icon: '🧬',
    summary:
      'Collections, fields, routes, menus, views, themes, flow tools, permissions and settings are all config types. Each one gets validation, a JSON:API, an admin editor, history with diff and revert, and NATS refresh across every pod — from the framework, not per feature.',
    items: [],
    source: 'ROADMAP.md → The metadata contract; kn-core/crates/core-metadata',
  },
  {
    title: 'Tenant config as code',
    icon: '🌳',
    summary:
      'A tenant\'s configuration exports to one file tree by natural key. One plan/apply engine shows creates, updates, deletes and destructive DDL before anything changes, and a git connector saves a change as a pull request and reports drift.',
    items: [],
    source: 'kn-core/crates/core-config-tree, core-config-git; kn-protocol/openapi/core/config-plans.yaml',
  },
  {
    title: 'Cedar authorization in-process',
    icon: '🛡️',
    summary:
      'One Cedar policy set per tenant, compiled from profiles, groups, sharing and owner scope. Checks run in microseconds inside core and the edge, and list queries filter rows in SQL — no sidecar, no batch limit.',
    items: [],
    source: 'kn-core/crates/core-authz; kn-edge/crates/kn-edge-core/src/authz.rs',
  },
  {
    title: 'Durable by construction',
    icon: '📬',
    summary:
      'Every record and config change writes an outbox row in the same transaction. A relay publishes it to NATS JetStream with de-duplication, so a crash between commit and publish can no longer lose an event.',
    items: [],
    source: 'kn-core/crates/core-outbox; kn-sdk-rust/crates/kn-outbox',
  },
  {
    title: 'One sandbox for custom code',
    icon: '🧪',
    summary:
      'Tenant scripts and module hooks run as WebAssembly components on wasmtime, with fuel metering and memory caps. JavaScript runs on QuickJS compiled to Wasm; module write hooks and validators use the kn:extension WIT world.',
    items: [],
    source: 'kn-core/crates/core-wasm; kn-sdk-rust/crates/kn-extension, kn-js-engine',
  },
  {
    title: 'Agent-operable from day one',
    icon: '🤖',
    summary:
      'kn-mcp generates its tools from the caller\'s view of the tenant: records, flows, approvals, search, module actions and the config plan/apply engine. An agent acts as the signed-in user, and a destructive change needs the person\'s own approval.',
    items: [],
    source: 'kn-mcp/crates/kn-mcp; kn-core/modules/kn-mcp/kn-module.json',
  },
];

export const knCapabilities: Capability[] = [
  {
    title: 'Collections & storage',
    icon: '🗃️',
    summary: 'Runtime-defined collections, each a physical PostgreSQL table, served as JSON:API 1.1.',
    items: [
      '28 field types in the field-types catalog — picklists, formulas, rollups, auto-numbers, lookups, master-detail, currency, rich text, geolocation and more — over a closed set of storage types',
      'Tenants can add their own field types to the catalog (a storage type plus validation and formatting)',
      'Dynamic DDL with a reconcile step run by the migrate job, never by serving pods',
      'Validation rules and composite unique constraints; a field a constraint names cannot be deleted',
      'One formula engine in Rust, also built to WebAssembly so the browser evaluates exactly what the server does',
      'Record versions, history, diff and one-click revert',
    ],
    source: 'kn-core/crates/core-model, core-storage, core-formula, core-formula-wasm; records/field-types.json',
  },
  {
    title: 'JSON:API, exactly',
    icon: '⚡',
    summary: 'Every API under /api follows JSON:API 1.1 — media type, documents, relationships, errors.',
    items: [
      'Filtering, sorting, sparse fieldsets, include and pagination links on every collection',
      'Aggregates (count, sum, avg, min, max) grouped by field at /api/{collection}/_aggregate',
      'Full-text search on PostgreSQL tsvector, under the same row and field security as reads',
      'Contracts first: every interface is OpenAPI, AsyncAPI or JSON Schema in kn-protocol, and Rust and TypeScript types are generated from it',
      'A typed web SDK (@kn/sdk) that speaks only application/vnd.api+json',
    ],
    source: 'kn-core/crates/core-query, core-search, core-api; kn-protocol/; kn-sdk-web/packages/sdk',
  },
  {
    title: 'Flows & automation',
    icon: '🔄',
    summary: 'A durable state-machine engine with a step catalog the designer reads.',
    items: [
      '8 state types: task, choice, pass, wait, parallel, map, succeed and fail',
      'JSONPath per RFC 9535 for every path in a flow definition',
      'Triggers: manual, record change, event topic and inbound webhook; cron schedules as scheduled jobs',
      'Core flow tools: run a sub-flow, create, update, delete, query and aggregate records, submit for approval, generate a document',
      'Modules add their own tools to the same catalog — kn-notify adds email',
      'Every flow run, and every run of a scheduled job, is a record you can open',
    ],
    source: 'kn-core/crates/core-flows (STATE_TYPES), core-flow-runs, core-jobs; records/flow-tools.json, trigger-types.json',
  },
  {
    title: 'Approvals',
    icon: '✅',
    summary: 'Approval processes as config, with an inbox and record locking.',
    items: [
      'Submit, approve, reject, recall and cancel — from the UI, a flow step, the CLI or an agent',
      'An approvals inbox for every user',
      'Approval processes are config items with history and plan/apply like everything else',
    ],
    source: 'kn-core/crates/core-approvals; components core.approvals.*; ui-routes core.app.approvals',
  },
  {
    title: 'Security & identity',
    icon: '🔒',
    summary: 'A Rust OpenID Connect provider per tenant, and a policy engine compiled from metadata.',
    items: [
      'OIDC provider per tenant: authorization code with PKCE, refresh-token rotation with reuse detection, client credentials, end-session',
      'Password sign-in, magic links, TOTP MFA, password recovery, OIDC federation, connected apps with consent, headless portal sign-in',
      '22 system permissions and 9 built-in profiles, including portal and guest',
      'Cedar policies per tenant for routes, records and fields; field-level security and server-only secrets that have no serializer',
      'A credentials vault: secrets are never settings and never enter an export',
      'A security audit log with typed events — sign-ins, lockouts, token reuse, vault reads',
    ],
    source: 'kn-identity/crates/kn-identity/src; kn-core/crates/core-authz, core-vault, core-protection; records/permissions.json, profiles.json',
  },
  {
    title: 'Multi-tenancy & settings',
    icon: '🏢',
    summary: 'Tenant isolation enforced by PostgreSQL row-level security through a typed transaction.',
    items: [
      'Tenant database access needs a TenantTx that bound the tenant; platform paths take a distinct PlatformTx',
      'One settings mechanism: 402 setting definitions resolved platform → tier → tenant → profile → user',
      'Tiers and quotas as data: an operator edits tiers without a deploy',
      'Sandboxes — child tenants that copy this tenant\'s configuration',
    ],
    source: 'kn-sdk-rust/crates/kn-db; kn-core/crates/core-settings, core-tenancy; platform/setting-definitions.json, tiers.json',
  },
  {
    title: 'Edge',
    icon: '🌐',
    summary: 'One public entry point, built on Cloudflare\'s Pingora proxy framework.',
    items: [
      'Resolves the tenant, matches the route table that packages declare, checks the access token or personal access token',
      'Runs the Cedar route check, then signs a Kn-Assertion every service verifies',
      'Rate limits and quotas, CORS, security headers and client-IP resolution',
      'WebSocket and SSE pass-through for realtime and streaming module routes',
    ],
    source: 'kn-edge/crates/kn-edge-core/src (pipeline, authz, limits, pat, upgrade); kn-edge/README.md',
  },
  {
    title: 'Modules',
    icon: '🧩',
    summary: 'One module contract for everything, from the edge to billing.',
    items: [
      'A manifest with tier (system, platform or tenant) and a runtime per capability: native, wasm or http',
      'Install by URL with a plan and consent; tenant edits survive an upgrade',
      'Service principals, signed calls, at-least-once module events with a dead letter',
      'Module-to-module ports brokered by core — kn-notify provides send, kn-files provides attachments',
      'A module\'s UI is declarative views over catalog components: it ships no UI code',
      'A Rust module SDK and a conformance kit that checks a running module',
    ],
    source: 'kn-core/crates/core-modules; kn-protocol/module; specs/p4/README.md',
  },
  {
    title: 'Email, files & observability',
    icon: '📦',
    summary: 'Platform modules that every tenant can enable.',
    items: [
      'kn-notify: SMTP delivery through a transactional outbox, locale-aware message templates, an email log, suppression and unsubscribe',
      'kn-files: presigned uploads straight to S3-compatible storage, attachments on records, cleanup when a record goes',
      'kn-observability: the tenant\'s request log, request detail, log viewer and metrics dashboards',
      'OpenTelemetry traces and metrics over OTLP from every service',
    ],
    source: 'kn-notify/README.md; kn-core/modules/kn-files, kn-observability/kn-module.json; kn-sdk-rust/crates/kn-telemetry',
  },
  {
    title: 'Documents',
    icon: '📄',
    summary: 'Data-driven PDFs from templates, rendered in core\'s sandbox.',
    items: [
      'Document templates are config: a block tree compiled to Typst, with record values passed as inputs, never as source',
      'A template editor with a live preview',
      'The document.generate flow tool and a "Generate PDF" record block',
    ],
    source: 'kn-core/crates/core-documents, documents-render; records/flow-tools.json; specs/p6/12-documents.md',
  },
];

export const knMcpTools = [
  { group: 'Records', tools: ['list_collections', 'describe_collection', 'list_records', 'get_record', 'create_record', 'update_record', 'delete_record', 'seed_records', 'search'] },
  { group: 'Automation', tools: ['describe_flow', 'run_flow', 'list_flow_runs', 'get_flow_run', 'submit_for_approval', 'list_approvals', 'module_action'] },
  { group: 'Configuration', tools: ['list_config_types', 'describe_config_type', 'list_config_items', 'get_config_item', 'plan_config', 'apply_config', 'export_config'] },
];

/** kn-cli/src/commands. */
export const knCliCommands = [
  { command: 'kelta auth login', what: 'Browser sign-in with PKCE on a loopback port, or a personal access token for scripts' },
  { command: 'kelta config plan | apply', what: 'Plan and apply a config tree to an environment, the same engine as the UI' },
  { command: 'kelta records …', what: 'List, get, create, update and delete records' },
  { command: 'kelta flow-runs …', what: 'Follow flow runs' },
  { command: 'kelta approve', what: 'Act on approvals' },
  { command: 'kelta sandbox …', what: 'Create, refresh and archive sandboxes' },
  { command: 'kelta sdk', what: 'Generate typed artifacts for the tenant\'s collections' },
  { command: 'kelta mcp install <client>', what: 'Connect an MCP client to the tenant, or run kelta mcp serve as a local bridge' },
];

export const knSetupAreas = [
  {
    title: 'Data model',
    icon: '🗃️',
    items: [
      'Collection wizard and collection detail: fields, record page and record form',
      'Records of every collection, with the generic record list, detail and form',
      'Search settings and the config dictionary over the dependency graph',
      'Packages: export and import config trees',
    ],
  },
  {
    title: 'Administration',
    icon: '👥',
    items: [
      'Users (internal and portal), invitations, sign-in links, MFA reset and unlock',
      'Profiles with a grant matrix for system, object and field permissions',
      'Sign-in methods, OIDC providers, password policy and connected apps',
      'Credentials vault, security audit, login history and email suppressions',
      'Settings, quotas, tenants and platform credentials',
    ],
  },
  {
    title: 'User interface',
    icon: '🎨',
    items: [
      'Routes & Navigation: rename a path, point a route at another view, restrict it by profile',
      'Menus, themes and the theme editor',
      'View builder with a palette, canvas, inspector and diagnostics',
      'The component catalog and slot assignments for record pages',
    ],
  },
  {
    title: 'Automation',
    icon: '🔄',
    items: [
      'Flow designer over the flow-tools catalog',
      'Flow runs and their detail',
      'Scheduled jobs, approvals and document templates',
    ],
  },
  {
    title: 'Environments',
    icon: '🧭',
    items: [
      'Sandboxes: child tenants that copy this tenant\'s configuration',
      'Config git: connect a repository, save to git as a pull request, see drift',
      'Setup audit trail and one-click recovery of any config item',
    ],
  },
  {
    title: 'Extensions',
    icon: '🧩',
    items: [
      'Modules: install by URL with a plan, upgrade, uninstall, dead-letter replay',
      'The platform module registry and its versions',
      'API operations and approved egress hosts',
    ],
  },
];

/** kn-core/metadata/system/records/ui-routes.json, components.json, ui-views.json. */
export const knUiStats = [
  { value: '111', label: 'Seeded routes — all editable' },
  { value: '94', label: 'Seeded views' },
  { value: '175', label: 'Catalog components' },
  { value: '6', label: 'Setup areas, themselves views' },
];

export const knArchitecture = [
  { service: 'kn-core', tech: 'Rust, axum, sqlx', purpose: 'Collections, storage, JSON:API, flows, approvals, authz, settings, modules host, documents' },
  { service: 'kn-edge', tech: 'Rust, Pingora', purpose: 'Tenant resolution, tokens, Cedar route check, rate limits, realtime pass-through' },
  { service: 'kn-identity', tech: 'Rust', purpose: 'Per-tenant OIDC provider, sign-in methods, MFA, federation, consent' },
  { service: 'kn-notify', tech: 'Rust', purpose: 'Email delivery, message templates, suppression' },
  { service: 'kn-files', tech: 'Rust, S3-compatible storage', purpose: 'Attachments with presigned uploads' },
  { service: 'kn-mcp', tech: 'Rust, rmcp', purpose: 'MCP tools and resources generated from metadata' },
  { service: 'kn-observability', tech: 'Rust', purpose: 'Request log, log viewer, metrics dashboards' },
  { service: 'kn-shell', tech: 'React 19, Vite', purpose: 'The single-page app that renders every page from tenant metadata' },
  { service: 'kn-cli', tech: 'TypeScript, Bun single binary', purpose: 'The kelta command line, served by each platform under /cli/' },
  { service: 'kn-apple', tech: 'SwiftUI', purpose: 'Native app for iPhone, iPad and Mac (in progress)' },
];

export const knStack = [
  { layer: 'Services', tech: 'Rust (edition 2024), axum 0.8, tokio, sqlx' },
  { layer: 'Edge proxy', tech: 'Pingora' },
  { layer: 'Authorization', tech: 'Cedar (cedar-policy), in-process' },
  { layer: 'Sandbox', tech: 'wasmtime components, QuickJS via javy' },
  { layer: 'Documents', tech: 'Typst, in the Wasm sandbox' },
  { layer: 'Data', tech: 'PostgreSQL with row-level security' },
  { layer: 'Events', tech: 'NATS JetStream with a transactional outbox' },
  { layer: 'Frontend', tech: 'React 19, Vite, Tailwind CSS 4, Biome' },
  { layer: 'Observability', tech: 'OpenTelemetry (OTLP)' },
];

/** What Kelta Next drops or replaces versus today's stack (ROADMAP.md → Infrastructure). */
export const knReplacements = [
  { today: 'Java 25 + Spring Boot services', next: 'Rust services that also run as one all-in-one binary' },
  { today: 'Cerbos PDP sidecar', next: 'Embedded Cedar, partial evaluation into SQL predicates' },
  { today: 'Redis', next: 'Dropped — NATS KV, in-process caches with NATS invalidation, Postgres ledgers' },
  { today: 'Spring Cloud Gateway', next: 'Pingora-based kn-edge' },
  { today: 'Spring Authorization Server', next: 'A Rust OpenID Connect provider' },
  { today: 'GraalVM polyglot JavaScript', next: 'wasmtime + QuickJS with fuel metering' },
  { today: 'Svix for webhooks', next: 'A native delivery engine on JetStream (planned)' },
  { today: 'PDFBox', next: 'Typst document templates' },
];

export interface KnPhase {
  phase: string;
  title: string;
  status: 'done' | 'building' | 'next';
  statusLabel: string;
  summary: string;
}

/** ROADMAP.md → Phases; README.md → Status; specs/p4, p5, p6, p8 README status lines. */
export const knRoadmap: { updated: string; phases: KnPhase[] } = {
  updated: '2026-12-02',
  phases: [
    {
      phase: 'Phase 0',
      title: 'Foundations and contracts',
      status: 'done',
      statusLabel: 'Done',
      summary: 'The protocol, the feature inventory decided by production usage, and twelve spikes — Cedar, wasmtime, Pingora, the outbox, NATS KV in place of Redis — each answered before any code.',
    },
    {
      phase: 'Phase 1',
      title: 'Walking skeleton',
      status: 'done',
      statusLabel: 'Gate passed 2026-11-02',
      summary: 'Core, identity, the edge, the outbox and the shell with its runtime router — on the all-in-one and split topologies from day one.',
    },
    {
      phase: 'Phase 2',
      title: 'Core breadth',
      status: 'done',
      statusLabel: 'Gate passed 2026-11-11',
      summary: 'All field types, formulas in one Rust engine built to Wasm, the per-tenant Cedar compiler, field-level security, PATs, realtime, search, the view builder, Routes & Navigation, and tenant config as code.',
    },
    {
      phase: 'Phase 3',
      title: 'Automation',
      status: 'done',
      statusLabel: 'Closed 2026-11-12',
      summary: 'The flow engine, scheduled jobs, inbound webhooks, wait/resume, approvals with an inbox, and the git connector for tenant config.',
    },
    {
      phase: 'Phase 4',
      title: 'Module host and SDKs',
      status: 'building',
      statusLabel: 'Building',
      summary: 'Protocol v2: manifests, install by URL with consent, service principals, module events and routes, the Wasm runtime mode, the Rust module SDK, and billing as the first tenant module.',
    },
    {
      phase: 'Phase 5',
      title: 'Platform modules',
      status: 'building',
      statusLabel: 'Building',
      summary: 'Identity complete (MFA, recovery, federation, consent, portal sign-in), kn-mcp, kn-observability, kn-notify and the kelta CLI against the new stack.',
    },
    {
      phase: 'Phase 6',
      title: 'Tenant capabilities',
      status: 'building',
      statusLabel: 'Building',
      summary: 'Sandboxes, attachments, bulk jobs, API operations and document templates in core; alerting, support and campaigns as tenant modules.',
    },
    {
      phase: 'Phase 7',
      title: 'Tenant migration',
      status: 'next',
      statusLabel: 'Next',
      summary: 'Tenants move one at a time, smallest first: rehearsed on a restored copy, checked by counts, checksums and the tenant\'s own tests, and reversible by routing the tenant back.',
    },
    {
      phase: 'Phase 8',
      title: 'Enhancements',
      status: 'building',
      statusLabel: 'Started',
      summary: 'Native apps over a shared Rust UI core (SwiftUI first), a permission simulator, record lifecycles, criteria sharing, custom API endpoints and a tenant\'s own database.',
    },
  ],
};
