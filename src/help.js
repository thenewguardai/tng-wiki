import pc from 'picocolors';

// Single source of truth for the CLI surface. Drives three things so they can
// never drift: the human `tng-wiki help`, per-command `tng-wiki <cmd> --help`,
// and the machine-readable `tng-wiki help --json` manifest agents read to onboard
// without probing every verb with --help.

// Reused flags
const WIKI = { name: '--wiki', value: '<slug>', desc: 'target a specific registered wiki (default: the wiki the cwd is inside, else the registered default)' };
const JSON_FLAG = { name: '--json', desc: 'structured, machine-readable output' };
const OFF_HOST = { name: '--off-host', desc: 'write even though this machine is not the wiki\'s librarian host (for when the home host is unavailable)' };

export const COMMANDS = [
  {
    name: 'init', group: 'Scaffolding',
    summary: 'Scaffold a new LLM wiki (interactive, or headless with --yes)',
    usage: 'tng-wiki init                 # interactive\n       tng-wiki init --yes --dir <path> [--domain <d>] [--agent <a>] [--name <n>] [--no-integrations]',
    args: [],
    flags: [
      { name: '--yes', alias: '-y', desc: 'run headless with no prompts (requires --dir) — the agent path' },
      { name: '--dir', value: '<path>', desc: 'where to create the wiki' },
      { name: '--domain', value: '<d>', desc: 'ai-research | competitive-intel | publication | business-ops | learning | software-engineering | code-archaeology | blank (default: blank)' },
      { name: '--agent', value: '<a>', desc: 'claude-code | codex | cursor | all (default: claude-code)' },
      { name: '--name', value: '<n>', desc: 'wiki name (default: derived from domain)' },
      { name: '--scope', value: '<sentence>', desc: 'one sentence on what the wiki covers - seeds the hand-authored `## Scope` section in AGENTS.md and the manifest description (interactive init prompts for it)' },
      { name: '--code-authority', value: '<path>', desc: 'repeatable: code tree to ground against (Layer 3B) — prefer wiki-relative paths; absolute paths warn' },
      { name: '--git', desc: 'initialize a git repo (default: off in --yes mode)' },
      { name: '--qmd', desc: 'register a QMD collection (default: off)' },
      { name: '--no-integrations', desc: 'shorthand for --no-git --no-qmd' },
      { name: '--into-existing', alias: '--adopt', desc: 'adopt a non-empty dir: never overwrite existing files, merge .gitignore' },
      { name: '--force', desc: 'replace an existing registry entry of the same name' },
      { name: '--lead', value: '<name>=<path>', desc: 'register an external lead archive (repeatable, --yes mode) — searchable with `search --include-leads`, never citable' },
    ],
    examples: [
      'tng-wiki init',
      'tng-wiki init --yes --dir ./my-wiki --domain software-engineering --name "My Wiki"',
      'tng-wiki init --yes --dir . --into-existing --no-integrations',
      'tng-wiki init --yes --dir ./wiki --domain software-engineering --lead ai-archive=../legacy/ai-docs',
    ],
  },
  {
    name: 'join', group: 'Registry',
    summary: 'Onboard this machine to a shared wiki repo: clone (or adopt), register this host\'s wikis, install the skill, list authorities needing localize, check PATH',
    usage: 'tng-wiki join <git-url> [--path <dir>] [--json]',
    args: [{ name: 'git-url', required: true, desc: 'the wiki repo\'s clone URL' }],
    flags: [
      { name: '--path', value: '<dir>', desc: 'where to clone (default: ~/<repo name>); an existing clone of the same remote is adopted' },
      JSON_FLAG,
    ],
    examples: ['tng-wiki join git@github.com:you/wikis.git', 'tng-wiki join git@github.com:you/wikis.git --path ~/wikis'],
  },
  {
    name: 'sync', group: 'Registry',
    summary: 'Pull the git repos behind registered wikis (fast-forward only) and report arrivals per wiki plus unpublished local commits; --push publishes (rebasing over incoming captures)',
    usage: 'tng-wiki sync [--wiki <slug>] [--push] [--quiet] [--json]',
    args: [],
    flags: [
      WIKI,
      { name: '--push', desc: 'the librarian\'s publish step: push local commits; on a diverged repo, rebase them onto upstream first (refuses over uncommitted tracked edits, never stashes; aborts cleanly on conflict)' },
      { name: '--quiet', desc: 'print only arrivals, published captures and problems - for a session-start hook' },
      { name: '--off-host', desc: 'with --push: publish local commits that change a wiki this machine is not librarian for' },
      JSON_FLAG,
    ],
    examples: ['tng-wiki sync', 'tng-wiki sync --push', 'timeout 20 tng-wiki sync --quiet'],
  },
  {
    name: 'register', group: 'Registry',
    summary: 'Register an existing wiki directory - or a monorepo of wikis - in the user registry',
    usage: 'tng-wiki register [path] [--shared | --host [<name>]] [--force] [--name <n>] [--default] [--yes]',
    args: [{ name: 'path', required: false, desc: 'wiki directory, or a monorepo root whose depth-1 children are wikis (default: current directory)' }],
    flags: [
      { name: '--shared', desc: 'stamp the wiki\'s committed manifest sharing: "shared" - maintained from multiple machines' },
      { name: '--host', value: '[<name>]', desc: 'stamp sharing: "host:<name>" (default: this hostname) - other machines will refuse to register it' },
      { name: '--force', desc: 'replace an existing same-slug entry that points elsewhere, or register another host\'s wiki anyway' },
      { name: '--name', value: '<n>', desc: 'override the registry name/slug' },
      { name: '--default', desc: 'set this wiki as the default' },
      { name: '--yes', desc: 'monorepo mode: no prompts - register shared + this host\'s wikis, skip unstamped and other hosts\'' },
    ],
    examples: ['tng-wiki register .', 'tng-wiki register ~/wikis/shared --shared', 'tng-wiki register ~/mattezell-wiki --yes', 'tng-wiki register ~/wikis/research --default'],
  },
  {
    name: 'unregister', group: 'Registry',
    summary: 'Remove a wiki from the registry (files left untouched)',
    usage: 'tng-wiki unregister <slug>',
    args: [{ name: 'slug', required: true, desc: 'registry slug (see `tng-wiki list`)' }],
    flags: [], examples: ['tng-wiki unregister research'],
  },
  {
    name: 'list', group: 'Registry', summary: 'List registered wikis',
    usage: 'tng-wiki list', args: [], flags: [], examples: ['tng-wiki list'],
  },
  {
    name: 'set-default', group: 'Registry', summary: 'Set the default wiki',
    usage: 'tng-wiki set-default <slug>',
    args: [{ name: 'slug', required: true, desc: 'registry slug' }], flags: [], examples: ['tng-wiki set-default research'],
  },
  {
    name: 'query', group: 'Wiki access', summary: "Print the wiki's index (wiki/index.md) — start here",
    usage: 'tng-wiki query [--wiki <slug>] [--json]', args: [], flags: [WIKI, JSON_FLAG],
    examples: ['tng-wiki query', 'tng-wiki query --wiki research'],
  },
  {
    name: 'read', group: 'Wiki access', summary: 'Print a wiki page by path, [[wikilink]], unique page stem, or cross-wiki slug:page reference',
    usage: 'tng-wiki read <page> [--wiki <slug>] [--json]',
    args: [{ name: 'page', required: true, desc: 'path under wiki/ (`.md` optional, leading `wiki/` tolerated), a [[wikilink]], a unique page stem, or a qualified `<wiki-slug>:page` cross-wiki reference (resolves through the registry, overrides --wiki)' }],
    flags: [WIKI, JSON_FLAG],
    examples: ['tng-wiki read entities/openai.md', 'tng-wiki read openai', "tng-wiki read '[[openai]]'", 'tng-wiki read shared:llama-server'],
  },
  {
    name: 'search', group: 'Wiki access', summary: 'Case-insensitive search across wiki pages; ranks pages by shared words when the exact phrase is nowhere',
    usage: 'tng-wiki search <query> [--wiki <slug> | --all-wikis] [--regex] [--exact] [--limit <n>] [--include-raw] [--include-inbox] [--include-leads] [--json]',
    args: [{ name: 'query', required: true, desc: 'a word, a phrase or a whole question (quote multi-word)' }],
    flags: [
      WIKI,
      { name: '--all-wikis', desc: 'search every registered wiki; each hit is prefixed with its wiki slug (mutually exclusive with --wiki)' },
      { name: '--regex', desc: 'interpret the query as a regular expression' },
      { name: '--exact', desc: 'exact phrase only: no fallback to ranking pages by shared words, so no hits means the phrase is nowhere' },
      { name: '--limit', value: '<n>', desc: 'how many pages the word fallback returns (default: 10)' },
      { name: '--include-raw', desc: 'also search archival raw/ sources' },
      { name: '--include-inbox', desc: 'also search pending _inbox/ captures - hits tagged [inbox]; captures are never citable until filed' },
      { name: '--include-leads', desc: 'also search registered lead archives (.tng-wiki.json lead_archives) — hits tagged [lead:<name>]; leads are never citable' },
      JSON_FLAG,
    ],
    examples: ['tng-wiki search "openai"', 'tng-wiki search "PKCE" --include-raw', 'tng-wiki search "quantization" --all-wikis', 'tng-wiki search "why do long jobs get killed" --all-wikis --include-raw --include-inbox'],
  },
  {
    name: 'dismiss', group: 'Wiki access',
    summary: 'Record that a raw/ source was reviewed and nothing was worth compiling (leaves the ingest queue)',
    usage: 'tng-wiki dismiss raw/<path> --reason "<why>" [--by <who>] [--undo] [--wiki <slug>] [--json]',
    args: [{ name: 'raw/<path>', required: true, desc: 'the source, as listed by tng-wiki sources' }],
    flags: [
      { name: '--reason', value: '"<why>"', desc: 'required: why nothing was worth compiling (recorded in .tng-wiki/dismissals.json)' },
      { name: '--by', value: '<who>', desc: 'optional attribution (agent/session or human)' },
      { name: '--undo', desc: 'remove the dismissal - the source returns to the ingest queue' },
      WIKI, OFF_HOST, JSON_FLAG,
    ],
    examples: ['tng-wiki dismiss raw/captures/dup-notes.md --reason "superseded by the 08-14 capture"'],
  },
  {
    name: 'graduate', group: 'Wiki access',
    summary: 'Move an _inbox/ capture into raw/ so pages can cite it (_inbox/ is not a citable root)',
    usage: 'tng-wiki graduate <inbox-item> [--to raw/<dir>] [--as <filename>] [--wiki <slug>] [--json]',
    args: [{ name: 'inbox-item', required: true, desc: 'file under _inbox/, with or without the _inbox/ prefix' }],
    flags: [
      { name: '--to', value: '<raw/dir>', desc: 'destination directory under raw/ (default: raw/captures)' },
      { name: '--as', value: '<filename>', desc: 'rename on the way in (collisions are expected: capturing sessions cannot see raw/); records graduated_from: frontmatter' },
      WIKI, OFF_HOST, JSON_FLAG,
    ],
    examples: ['tng-wiki graduate session-notes.md', 'tng-wiki graduate briefs/q3-brief.md --to raw/briefs', 'tng-wiki graduate 2026-08-04-notes.md --as 2026-08-06-routing-addendum.md'],
  },
  {
    name: 'capture', group: 'Wiki access',
    summary: 'Drop a new note into a wiki\'s _inbox/ and publish it straight to the wiki repo\'s upstream (never touches your index or working tree; queues when offline)',
    usage: 'tng-wiki capture --wiki <slug> [--file <path> | stdin] [--title <t>] [--name <file>] [--also <slug,slug>] [--trailer <line>]... [--no-push] [--json]',
    args: [], flags: [
      { name: '--wiki', value: '<slug>', desc: 'the best-fit wiki (default: the wiki the cwd is inside; never the registered default - without a target, the wikis\' scopes are printed)' },
      { name: '--file', value: '<path>', desc: 'the note to capture (default: stdin)' },
      { name: '--title', value: '<t>', desc: 'title when the note has no frontmatter title or # heading' },
      { name: '--name', value: '<file>', desc: 'file name in _inbox/ (default: <date>-<slugified title>.md; a taken name gets -2, -3, ...)' },
      { name: '--also', value: '<slug,slug>', desc: 'other wikis the librarian should consider (recorded as `also:`); capture once, never duplicate' },
      { name: '--trailer', value: '<line>', desc: 'repeatable: extra commit-message trailer (e.g. a session link)' },
      { name: '--no-push', desc: 'commit locally only (the same path-scoped commit used when the repo has no upstream)' },
      JSON_FLAG,
    ],
    examples: [
      'tng-wiki capture --wiki projects --file /tmp/finding.md',
      'printf \'# Title\\n\\nBody\\n\' | tng-wiki capture --wiki research --also infra',
    ],
  },
  {
    name: 'librarian', group: 'Wiki access',
    summary: 'Show or set the wiki\'s librarian home host - the one machine that files, grounds and publishes it; every other machine captures',
    usage: 'tng-wiki librarian [--wiki <slug>] [--set <host> | --set-here | --clear] [--json]',
    args: [], flags: [
      WIKI,
      { name: '--set', value: '<host>', desc: 'stamp `librarian: <host>` in the committed .tng-wiki.json (hostnames compare case-insensitively)' },
      { name: '--set-here', desc: 'stamp this machine as the librarian (TNG_WIKI_HOST overrides the OS hostname)' },
      { name: '--clear', desc: 'remove the field - any machine may maintain the wiki again' },
      JSON_FLAG,
    ],
    examples: ['tng-wiki librarian --wiki projects', 'tng-wiki librarian --wiki projects --set-here'],
  },
  {
    name: 'claim', group: 'Wiki access',
    summary: 'Advisory machine-local lease on a wiki - tells concurrent sessions on this machine you are its librarian right now',
    usage: 'tng-wiki claim [--ttl <minutes>] [--as "<holder>"] [--note "..."] [--force] [--wiki <slug>] [--json]',
    args: [],
    flags: [
      { name: '--ttl', value: '<minutes>', desc: 'lease duration (default 120); expiry is the only staleness mechanism, so a dead session simply ages out' },
      { name: '--as', value: '<holder>', desc: 'holder label (default user@host); the same holder re-claiming renews' },
      { name: '--note', value: '<text>', desc: 'shown to other sessions alongside the holder' },
      { name: '--force', desc: 'take over another holder\'s unexpired lease' },
      WIKI, JSON_FLAG,
    ],
    examples: ['tng-wiki claim --note "ingest pass"', 'tng-wiki claim --wiki shared --ttl 30'],
  },
  {
    name: 'release', group: 'Wiki access',
    summary: 'Release the advisory lease on a wiki',
    usage: 'tng-wiki release [--wiki <slug>] [--json]',
    args: [], flags: [WIKI, JSON_FLAG],
    examples: ['tng-wiki release'],
  },
  {
    name: 'log', group: 'Wiki access',
    summary: 'Append a correctly-formatted entry to wiki/log.md (the canonical emitter of the schema\'s log format)',
    usage: 'tng-wiki log --type <t> --desc "..." [--source <path>]... [--created <page>]... [--updated <page>]... [--author "..."] [--notes "..."] [--wiki <slug>] [--json]',
    args: [],
    flags: [
      { name: '--type', value: '<t>', desc: 'entry type - validated against the wiki schema\'s `Types:` line when present (e.g. ingest, query, lint)' },
      { name: '--desc', value: '<text>', desc: 'one-line description (the entry heading)' },
      { name: '--source', value: '<path>', desc: 'repeatable: source path(s) for the Source field' },
      { name: '--created', value: '<page>', desc: 'repeatable: pages created' },
      { name: '--updated', value: '<page>', desc: 'repeatable: pages updated' },
      { name: '--author', value: '<who>', desc: 'optional attribution token (agent/model + session), pairs with lintable provenance' },
      { name: '--notes', value: '<text>', desc: 'freeform notes field' },
      WIKI, OFF_HOST, JSON_FLAG,
    ],
    examples: ['tng-wiki log --type ingest --desc "compiled Q3 brief" --source raw/briefs/q3.md --updated wiki/roadmap.md'],
  },
  {
    name: 'inbox', group: 'Wiki access', summary: 'List pending _inbox/ captures across every registered wiki (the librarian triage queue)',
    usage: 'tng-wiki inbox [--wiki <slug>] [--json]',
    args: [], flags: [{ name: '--wiki', value: '<slug>', desc: 'only this registered wiki (default: every registered wiki)' }, JSON_FLAG],
    examples: ['tng-wiki inbox', 'tng-wiki inbox --wiki projects --json'],
  },
  {
    name: 'sources', group: 'Wiki access', summary: 'List raw sources; compiled-state is derived from citations, never a flag',
    usage: 'tng-wiki sources [--uncompiled] [--wiki <slug>] [--json]',
    args: [], flags: [{ name: '--uncompiled', desc: 'only pending sources (cited by no page, not dismissed) - the ingest queue' }, WIKI, JSON_FLAG],
    examples: ['tng-wiki sources --uncompiled'],
  },
  {
    name: 'ground', group: 'Grounding & lint',
    summary: 'Structural ground-check: attribution, dead cites, staleness, code authorities, lead archives, per-citation churn (zero-LLM)',
    usage: 'tng-wiki ground [--page <path>] [--at-ref] [--update-lock] [--fix-moved] [--fix-index] [--fix-dates] [--wiki <slug>] [--json]',
    args: [], flags: [
      { name: '--page', value: '<path>', desc: 'scope the check to a single page; with --update-lock, also scopes the lock update - other pages\' entries are preserved ("verify one thing, lock one thing")' },
      { name: '--at-ref', desc: "resolve code-authority citations at each authority's pinned git ref" },
      { name: '--update-lock', desc: 'record per-citation content hashes + authority SHAs in wiki/.tng-wiki.lock.json — run after verify/reconcile to bless current state' },
      { name: '--fix-moved', desc: 'rewrite #L anchors for cites whose locked content moved unchanged (the only safe auto-fix; updates the lockfile)' },
      { name: '--fix-index', desc: 'rewrite the index.md header to the measured page count and newest page date (deterministic repair of index_header_drift)' },
      { name: '--fix-dates', desc: 'set frontmatter `updated` to the page file\'s last change date (git commit date, mtime fallback) on pages flagged frontmatter_updated_stale' },
      WIKI, OFF_HOST, JSON_FLAG,
    ],
    examples: ['tng-wiki ground', 'tng-wiki ground --at-ref --json', 'tng-wiki ground --update-lock', 'tng-wiki ground --fix-moved', 'tng-wiki ground --fix-index', 'tng-wiki ground --fix-dates --page systems/api.md'],
  },
  {
    name: 'cite', group: 'Grounding & lint',
    summary: 'Show each citation in a page next to the exact source lines it cites (claim-by-evidence review)',
    usage: 'tng-wiki cite show <page> [--wiki <slug>] [--at-ref] [--cite <n|key>] [--context <lines>] [--json]',
    args: [
      { name: 'show', required: true, desc: 'subcommand (only `show` exists today)' },
      { name: 'page', required: true, desc: 'page path under wiki/, e.g. entities/openai.md (a wiki/ prefix is also accepted)' },
    ],
    flags: [
      WIKI,
      { name: '--at-ref', desc: "read code-authority citations at each authority's pinned git ref instead of the working tree" },
      { name: '--cite', value: '<n|key>', desc: 'limit to one citation, by index from the listing or by literal cite key' },
      { name: '--context', value: '<lines>', desc: 'lines shown for raw and whole-file cites (default: 20); ranged cites always show the exact range' },
      JSON_FLAG,
    ],
    examples: [
      'tng-wiki cite show entities/auth.md',
      'tng-wiki cite show entities/auth.md --cite 3',
      'tng-wiki cite show entities/auth.md --at-ref --json',
    ],
  },
  { name: 'drift', group: 'Grounding & lint', summary: 'List pages carrying ⚠️ DRIFT? markers', usage: 'tng-wiki drift [--wiki <slug>] [--json]', args: [], flags: [WIKI, JSON_FLAG], examples: ['tng-wiki drift'] },
  { name: 'unsourced', group: 'Grounding & lint', summary: 'List pages carrying ⚠️ UNSOURCED? markers', usage: 'tng-wiki unsourced [--wiki <slug>] [--json]', args: [], flags: [WIKI, JSON_FLAG], examples: ['tng-wiki unsourced'] },
  { name: 'unverified', group: 'Grounding & lint', summary: 'List pages carrying ⚠️ UNVERIFIED? markers', usage: 'tng-wiki unverified [--wiki <slug>] [--json]', args: [], flags: [WIKI, JSON_FLAG], examples: ['tng-wiki unverified'] },
  { name: 'stale', group: 'Grounding & lint', summary: 'List pages carrying ⚠️ STALE? markers', usage: 'tng-wiki stale [--wiki <slug>] [--json]', args: [], flags: [WIKI, JSON_FLAG], examples: ['tng-wiki stale'] },
  { name: 'orphans', group: 'Grounding & lint', summary: 'List wiki pages with no inbound [[wikilinks]]', usage: 'tng-wiki orphans [--wiki <slug>] [--json]', args: [], flags: [WIKI, JSON_FLAG], examples: ['tng-wiki orphans'] },
  {
    name: 'rounds', group: 'Grounding & lint',
    summary: 'Maintenance dashboard — the lint counts behind "do your rounds"',
    usage: 'tng-wiki rounds [--wiki <slug>] [--json]', args: [], flags: [WIKI, JSON_FLAG],
    examples: ['tng-wiki rounds', 'tng-wiki rounds --json'],
  },
  {
    name: 'upgrade', group: 'Scaffolding',
    summary: 'Regenerate a wiki\'s schema + doctrine after a CLI update, preserving hand-authored sections',
    usage: 'tng-wiki upgrade [path] [--wiki <slug> | --all] [--domain <d>] [--dry-run] [--json]',
    args: [{ name: 'path', required: false, desc: 'explicit wiki directory (default: the wiki the cwd is inside, else the registered default)' }],
    flags: [
      WIKI,
      { name: '--domain', value: '<d>', desc: 're-domain the wiki while upgrading (e.g. software-engineering → code-archaeology); updates .tng-wiki.json and the registry' },
      { name: '--all', desc: 'upgrade every registered wiki present on this machine (registered-but-missing paths are reported and skipped; not combinable with --wiki, a path, or --domain)' },
      { name: '--dry-run', desc: 'report what would change without writing anything' },
      OFF_HOST, JSON_FLAG,
    ],
    examples: ['tng-wiki upgrade --dry-run', 'tng-wiki upgrade', 'tng-wiki upgrade --all --dry-run', 'tng-wiki upgrade --wiki research --domain code-archaeology'],
  },
  {
    name: 'split', group: 'Scaffolding',
    summary: 'Analyze extracting a subset of a wiki into its own wiki (dry-run only: what moves, which lock entries transplant, which links go cross-wiki)',
    usage: 'tng-wiki split --pages <glob|zone> [--pages ...] --into <path> [--name <slug>] [--wiki <slug>] --dry-run [--json]',
    args: [],
    flags: [
      { name: '--pages', value: '<glob|zone>', desc: 'repeatable: pages to extract, matched against paths under wiki/ - a page path, a stem path, or a zone directory (zones/compliance, entities/acme.md, systems/**)' },
      { name: '--into', value: '<path>', desc: 'destination directory for the new wiki (need not exist; must be outside the source wiki)' },
      { name: '--name', value: '<slug>', desc: 'registry slug for the destination (default: derived from the --into basename); used to preview [[slug:page]] rewrites' },
      { name: '--dry-run', desc: 'required in this version - split only reports; the mutating split is not implemented yet' },
      WIKI, JSON_FLAG,
    ],
    examples: [
      'tng-wiki split --pages zones/compliance --into ../compliance-wiki --dry-run',
      'tng-wiki split --pages "systems/kpom*" --pages entities/acme.md --into ~/wikis/kpom --name kpom --dry-run --json',
    ],
  },
  {
    name: 'localize', group: 'Scaffolding',
    summary: 'Reconcile a shared wiki with THIS machine: remap or trust code authorities whose paths differ',
    usage: 'tng-wiki localize [path] [--wiki <slug>] [--set <name>=<path>]... [--trust <name>]... [--clear <name>]... [--yes] [--json]',
    args: [{ name: 'path', required: false, desc: 'explicit wiki directory (default: the wiki the cwd is inside, else the registered default)' }],
    flags: [
      WIKI,
      { name: '--set', value: '<name>=<path>', desc: 'repeatable: point a code authority at its local path on this machine' },
      { name: '--trust', value: '<name>', desc: "repeatable: accept the author's recorded verification as truth; skip local checks (no checkout needed)" },
      { name: '--clear', value: '<name>', desc: 'repeatable: remove a local override (back to unresolved)' },
      { name: '--yes', desc: 'non-interactive: apply --set/--trust/--clear (or just report status) without prompting' },
      JSON_FLAG,
    ],
    examples: [
      'tng-wiki localize',
      'tng-wiki localize --set foglifter-ng=~/dev/foglifter-ng --trust kpom-legacy',
      'tng-wiki localize --yes --json',
    ],
  },
  {
    name: 'install-skill', group: 'Agent integration',
    summary: 'Install the Claude Code skill (teaches every session the verbs)',
    usage: 'tng-wiki install-skill [--force] [--uninstall]',
    args: [], flags: [{ name: '--force', desc: 'overwrite an existing skill' }, { name: '--uninstall', desc: 'remove the installed skill' }],
    examples: ['tng-wiki install-skill'],
  },
  {
    name: 'connect', group: 'Agent integration',
    summary: 'Point agent sessions in another repo at a wiki (writes a git-excluded CLAUDE.local.md)',
    usage: 'tng-wiki connect [repo-path] [--wiki <slug>] [--agent <a>] [--remove]',
    args: [{ name: 'repo-path', required: false, desc: 'target repo (default: current directory)' }],
    flags: [WIKI, { name: '--agent', value: '<a>', desc: 'claude-code | codex | cursor | all (default: claude-code)' }, { name: '--remove', desc: 'remove the managed block and its .git/info/exclude entry' }],
    examples: ['tng-wiki connect ~/code/some-app --wiki research'],
  },
  {
    name: 'status', group: 'Diagnostics', summary: 'Basic wiki health snapshot',
    usage: 'tng-wiki status [path] [--wiki <slug>] [--json]',
    args: [{ name: 'path', required: false, desc: 'explicit wiki directory (bypasses the registry — mutually exclusive with --wiki; default: the wiki the cwd is inside, else the registered default)' }],
    flags: [WIKI, JSON_FLAG],
    examples: ['tng-wiki status', 'tng-wiki status --wiki research', 'tng-wiki status --json'],
  },
  {
    name: 'doctor', group: 'Diagnostics',
    summary: 'Environment + registry check with the recommended next step (orient here)',
    usage: 'tng-wiki doctor [path] [--install-shim] [--json]', args: [{ name: 'path', required: false, desc: 'directory to inspect (default: current)' }],
    flags: [
      { name: '--install-shim', desc: 'write ~/.local/bin/tng-wiki: a wrapper with absolute node + CLI paths, so non-interactive shells (ssh host cmd, agent harnesses) and nvm version switches still find the CLI' },
      JSON_FLAG,
    ],
    examples: ['tng-wiki doctor', 'tng-wiki doctor --json', 'tng-wiki doctor --install-shim'],
  },
  {
    name: 'help', group: 'Diagnostics',
    summary: 'Show help; `help --json` emits the full machine-readable command manifest',
    usage: 'tng-wiki help [command] [--json]',
    args: [{ name: 'command', required: false, desc: 'show detailed help for one command' }],
    flags: [JSON_FLAG],
    examples: ['tng-wiki help', 'tng-wiki help --json', 'tng-wiki help search', 'tng-wiki search --help'],
  },
];

const BY_NAME = new Map(COMMANDS.map((c) => [c.name, c]));
const GROUP_ORDER = ['Scaffolding', 'Registry', 'Wiki access', 'Grounding & lint', 'Agent integration', 'Diagnostics'];

export function hasCommand(name) {
  return BY_NAME.has(name);
}

// Agent onboarding recipes — copy-pasteable, so a session can set up or adopt a
// wiki from one read instead of probing.
export const ONBOARDING = {
  orient: 'tng-wiki doctor                     # state of this dir + the recommended next step',
  commandSurface: 'tng-wiki help --json               # this manifest: every command, flag, and example',
  createNew: 'tng-wiki init --yes --dir <path> --domain <d> --agent claude-code --name "<name>"',
  adoptExisting: 'tng-wiki init --yes --dir . --into-existing --no-integrations',
  registerExisting: 'tng-wiki register <path>            # if the wiki already exists on disk',
  query: 'tng-wiki query --wiki <slug>        # then search/read; --wiki omitted uses the default',
  connectOtherRepo: 'tng-wiki connect <repo> --wiki <slug>  # make sessions in another repo aware of it',
  rounds: 'tng-wiki rounds --wiki <slug>       # maintenance dashboard ("do your rounds")',
};

function commandToJson(c) {
  return {
    name: c.name,
    group: c.group,
    summary: c.summary,
    usage: c.usage,
    args: c.args ?? [],
    flags: (c.flags ?? []).map((f) => ({ name: f.name, alias: f.alias ?? null, value: f.value ?? null, description: f.desc })),
    examples: c.examples ?? [],
  };
}

export function commandJson(name) {
  const c = BY_NAME.get(name);
  return c ? commandToJson(c) : null;
}

export function manifest(version) {
  return {
    tool: 'tng-wiki',
    version: version ?? null,
    summary: 'Scaffold and maintain LLM-maintained markdown knowledge bases. Zero-LLM CLI; the agent is the intelligence.',
    conventions: {
      wikiFlag: 'Most verbs accept --wiki <slug> to target a registered wiki; omit it to use the default.',
      jsonFlag: 'Most verbs accept --json for structured output.',
      registry: 'Wikis are registered in ~/.tng-wiki/registry.json and reachable by slug from any directory.',
      perCommandHelp: 'Every command supports --help (add --json for the structured form).',
    },
    onboarding: ONBOARDING,
    globalFlags: [
      { name: '--wiki', value: '<slug>', description: WIKI.desc },
      { name: '--json', value: null, description: JSON_FLAG.desc },
      { name: '--help', alias: '-h', value: null, description: 'show help for the command (with --json for the structured form)' },
      { name: '--version', alias: '-v', value: null, description: 'print the tng-wiki version' },
    ],
    commands: COMMANDS.map(commandToJson),
  };
}

// ---- human renderers ----

export function renderCommandHelp(name) {
  const c = BY_NAME.get(name);
  if (!c) { console.log(`Unknown command: ${name}`); return; }
  const out = [];
  out.push(`${pc.bold(c.name)} ${pc.dim('— ' + c.summary)}`);
  out.push('');
  out.push(`${pc.bold('Usage:')} ${c.usage}`);
  if (c.args?.length) {
    out.push('');
    out.push(pc.bold('Arguments:'));
    for (const a of c.args) out.push(`  ${pc.cyan(a.name.padEnd(14))} ${a.desc}${a.required ? '' : pc.dim(' (optional)')}`);
  }
  if (c.flags?.length) {
    out.push('');
    out.push(pc.bold('Flags:'));
    for (const f of c.flags) {
      const label = `${f.name}${f.value ? ' ' + f.value : ''}${f.alias ? ', ' + f.alias : ''}`;
      out.push(`  ${pc.cyan(label.padEnd(22))} ${f.desc}`);
    }
  }
  if (c.examples?.length) {
    out.push('');
    out.push(pc.bold('Examples:'));
    for (const e of c.examples) out.push(`  ${pc.dim('$')} ${e}`);
  }
  console.log(out.join('\n'));
}

export function renderTopHelp() {
  const out = [];
  out.push(`${pc.bold('Usage:')} tng-wiki <command> [options]`);
  out.push('');
  const width = Math.max(...COMMANDS.map((c) => c.name.length));
  for (const group of GROUP_ORDER) {
    const cmds = COMMANDS.filter((c) => c.group === group);
    if (!cmds.length) continue;
    out.push(pc.bold(group + ':'));
    for (const c of cmds) out.push(`  ${pc.cyan(c.name.padEnd(width))}  ${c.summary}`);
    out.push('');
  }
  out.push(pc.dim('Most verbs accept --wiki <slug> and --json. Every command supports --help.'));
  out.push('');
  out.push(pc.bold('Agent quick start:'));
  out.push(`  ${pc.dim('$')} tng-wiki help --json     ${pc.dim('# full command surface, machine-readable')}`);
  out.push(`  ${pc.dim('$')} tng-wiki doctor          ${pc.dim('# state of this directory + recommended next step')}`);
  out.push('');
  out.push(`${pc.bold('Guide:')} ${pc.underline('https://thenewguard.ai/features/llm-wiki-guide')}`);
  console.log(out.join('\n'));
}
