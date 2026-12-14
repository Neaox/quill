# ADR-010: Search architecture

**Status:** Accepted
**Date:** 2026-09-12
**Related:** quill-plan.md section 15; ADR-012; decision D10; research R9

## Context

Search must be fast, permission-aware, and available to self-hosters without extra services, while leaving room for a dedicated engine or semantic search later.

## Decision

- The first implementation is PostgreSQL full-text search: weighted `tsvector` columns (title A, headings B, body C), `pg_trgm` for fuzzy matching and typo tolerance, `ts_headline` for snippets.
- All search goes through a `SearchIndex` interface (`index`, `remove`, `query`) in `packages/search`. Application code never writes SQL for search.
- Permission filtering joins a materialised effective-permission table (ADR-012). Results never reveal titles the principal cannot read. Public search is scoped to public content and rate limited.
- Indexing is driven by `DocumentPublished` outbox events. A reindex command rebuilds the index from the content store.
- Meilisearch, Typesense, or a semantic index are later implementations of the same interface.

## Alternatives considered

- **Meilisearch from the start.** Rejected: an extra service for every self-hoster before the ranking requirements are known.
- **Search inside the application without an interface.** Rejected: guarantees a rewrite when the engine changes.

## Consequences

- R9 measures ranking quality and query latency against the performance budget (300 ms at 50,000 documents) and may adjust weights, not the architecture.

## Amendment, 2026-10-17: finding what somebody has published (`by:` and `team:`)

People look for a page by who wrote it as often as by what it says ("Sam wrote the pricing doc, I can't remember its name"; "what has Platform written about on-call?"). The query language gains two filters, `by:` and `team:`, and the index learns who has published each document.

**Who.** A document's *contributors* are everyone who has published a revision of it, as the revisions recorded them: a name and an address. They come from the revisions index (`RevisionsIndexRepository.listContributors`), once each, by lower-case address, under the name last used. The address is the identity because it is stable where a display name is edited and spelt differently in different tools. They are not accounts: a revision that arrived through Git sync names someone who may never have had one, and is still findable. `IndexableDocument` is version 2; version 1 is still read (rule 17), and the migration fills every existing row from the revisions, so nobody has to run `quill reindex` for the filters to work on what is already indexed.

**How it is stored.** Two columns on `document_search`: `contributor_emails text[]` (GIN) for exact matching, and `contributors_text` (one lower-case line per person, name then address, trigram-indexed where the extension is available) for matching part of a name. A line each, so a needle cannot run from one person into the next.

**How it is asked.** `by:me` is the account the request is made as, read from the user principals in the visibility filter. A value with an `@` is an address, matched exactly. Anything else is part of a name or an address, matched as plain text; `%` and `_` are escaped and the value is a bound parameter. `team:` is a group by name with the groups nested inside it, or a unit by name or slug with all of its groups, and finds what any member has published.

**Teams are resolved when the search runs.** Nothing about a team is stored in the index. A person joining or leaving a team, or a group being renamed, takes effect on the next search with no reindex and no event, and a name that matches nothing is an empty set of people and so matches no document, never every one. This follows the precedent `collection:` and `in:` set: the engine resolves a name against the tables it shares a database with, inside the query.

**Privacy.** Both filters narrow inside the same permission filter as every other clause, so they never widen what the caller may read. They are not answered on the public site: `by:somebody@company.com` would confirm to a stranger that an address wrote a published page, so `/s/<site>/search` says it is not offered and does not ask the engine.

## Alternatives considered (people and teams)

- **Store a document's teams in the index.** Rejected: membership changes would have to be events that reindex every document an affected person touched, to save a join over a table that is small and indexed.
- **A people-resolver service between the query and the engine.** Rejected: a second place that knows what a name means, and a hop to cover a join. `collection:` and `in:` already resolve in SQL.
- **Index user ids.** Rejected for now: revisions record a name and an address, not an account, so ids would lose the Git-synced authors and every revision written before ids were recorded. The address is the key that exists for all of them.

## Consequences (people and teams)

- A person who changes their address stops matching what they published under the old one until revisions are rewritten; searching by name still finds them.
- `by:` over a name is a substring match, so a short value matches many people. That is the same trade a typeahead makes, and the result is still only what the caller may read.

## Amendment, 2026-10-17: richer results and filter suggestions

A result row shows more than a title and a snippet, and the search box completes the value of a filter as it is typed.

**Richer hits.** A hit now also carries the document's `status` and `updatedAt` (from the document row the route already loads), its first five `tags` (from the index row the hit was read from, which is why `SearchHit` gains `tags`), and its `contributors` (at most three names, most recent publisher first) with a `contributorCount`. The contributors come from one new batch query on the revisions index, `listContributorsForDocuments`, so a page costs one query however many hits it has. They are names only: the response never carries an address.

**Suggestions.** `GET /api/search/suggestions?field=&prefix=` completes `by:`, `team:`, `tag:`, `collection:`, `in:` and `status:`. The rule is the one the rest of this ADR sets: a suggestion is a search result with the document left off, drawn from what the caller may read.

- `by` and `tag` are answered by the engine, through a new `SearchIndex.suggest` that takes the same `VisibilityFilter` as `search` and applies it inside the query, using the same visible-documents resolver. A name or a tag that appears only on a document the caller is denied is never selected. People are the display names of *accounts* whose address is among the contributors of a document the caller may read: the join to accounts is what keeps a Git-synced author with no account, and every address, out of the answer.
- `team` is a unit or a group by name, restricted to the units that are the unit of a workspace the caller may read, or an ancestor of one. Units are private to one another (ADR-012), so a stranger cannot use the box to enumerate the organisation's structure. `collection` and `in` are the collections and workspaces the caller may read, from the same lists the navigation uses; `status` is the fixed set of statuses.
- Relevance is one function for every source (`rankSuggestions`): labels that start with what was typed, then labels that contain it, alphabetical within each, case-insensitive, de-duplicated. The route shares the search rate-limit bucket and is not audited, for the reasons search is not.

The orchestration is an application service (`suggestSearchValues`), so the route stays thin and the rule is testable without HTTP.

**Consequences.** `SearchIndex` gains a method, so every engine adapter implements it. Suggestions for `by` and `tag` walk permission batches like a search and stop once the limit is filled, which means a later batch's values can rank below ones already found; the cost per keystroke stays bounded.

## Amendment, 2026-10-17: hierarchical tags, properties and facets

Three things so that people can narrow a search without remembering how a document was written: tags become a hierarchy, any front-matter key can be asked about on purpose, and a search can say what its results contain so they can be refined.

**Tags are hierarchical, with `/` as the separator.** `area/billing` is a child of `area`. `tag:area` finds a document tagged `area` or anything beneath it; `tag:area/billing` finds only that subtree. A tag is read in one place, `normaliseTag` and `expandTagPaths` in `@quill/search`: lower case, space trimmed from the tag and from each segment, empty segments dropped (`a//b` is `a/b`, `/a/` is `a`), and a tag that is only separators is no tag. The projection, the PostgreSQL adapter and the in-memory double all call it; nothing else re-implements it. `document_search.tag_paths` (GIN) holds every tag and every ancestor of every tag, so `tag:` is `tag_paths @> ARRAY[<normalised value>]` and is served by the index; `tags` keeps the tags as written (folded) for display. A value that is no tag matches no document. The tag paths are derived from `tags`, so `IndexableDocument` carries nothing new for them, and migration 0020 fills existing rows from `tags` in SQL: `tag_paths` is correct on upgrade (the migration test runs that statement over every seeded row and compares it to `expandTagPaths`). `tag:` suggestions offer every node of the hierarchy (`area` beside `area/billing`), from the same permission-filtered query as before, ranked by `rankSuggestions`.

**Properties: the front-matter keys that are not core fields.** Keys that are not core fields (everything `CoreFrontMatterSchema` does not name) are not searchable by default and are never offered in suggestions or facets. They are searchable only explicitly, with `prop:key=value`: the value is split at the first `=`, key and value are trimmed and lower-cased, and a filter with no `=`, an empty key or an empty value matches nothing, never everything. `IndexableDocument` is **version 3** and gains `properties: Record<string, string[]>`, computed by `extractProperties` from the whole front matter (rule 7: unknown keys survive into the projection): scalars (strings, finite numbers, booleans) and arrays of scalars only, with objects, nulls and nested arrays dropped; keys at most 64 characters and values at most 200 (dropped, not cut), at most 20 values per key and 30 keys per document, the extras dropped deterministically (the first 20 values in written order, the first 30 keys in code-point order). Stored in `document_search.properties jsonb` (GIN, `jsonb_path_ops`) and asked by containment, `properties @> jsonb_build_object(key, jsonb_build_array(value))`, with key and value as bound parameters. Versions 1 and 2 are still read (rule 17).

*Backfill.* A property lives in the content store, not in the index, so no migration can derive it: existing rows hold `{}` until their document is next published or `quill reindex` runs, and `prop:` finds nothing on them until then. `index_version` is left as it was on those rows, so they still say they have not been re-projected. Everything else in this amendment works on upgrade.

*Declarations.* A later layer of workspace property declarations (typed, searchable by their own key, such as `severity:high`) maps a declared key onto this index: a declaration says which key and which type, and the index already holds the values.

*Privacy.* `prop:` is for signed-in callers only, like `by:` and `team:`. The public site refuses it exactly as it refuses them (the page says searching by person, team or property is not offered, and the engine is not asked): otherwise a stranger could probe front matter the site never shows.

**Facets.** `GET /api/search` takes `facets`, a comma-separated subset of `tag,status,collection` (anything else is a `400`), and answers `facets` beside the results: for each, the top 8 values by count, then by label in code-point order, each `{ value, label, count }`. `value` is what goes after the filter key (`tag:<path>`, `status:<status>`, `collection:<name>`), `label` is the text to show.

- *Counts are over the whole set the query matches and the caller may read*, not the page. The permission filter is applied inside the same statement as the match, over the same batches of workspaces a search walks (all of them: counting cannot stop early), so a denied document never contributes to any count. A hierarchical tag counts its descendants.
- *Counts reflect the query as asked, including all its filters*, so they answer "what is in these results". A value the query already filters on is still returned; the web hides it.
- *The match is the strict one.* The engine counts the AND of every word, with the same typo arm the search's AND arm has, and never the OR widening that `search` falls back on when fewer than a screenful match. Counts therefore equal the number of results that paging a search to the end shows whenever the search did not widen, and a refinement's count is the number of results that refinement gives. When the search did widen (a half-remembered phrase finding near misses), the facets describe the exact matches only; counting a set whose size depends on a per-batch heuristic would make a count unreproducible.
- *Collections are counted by name.* The engine counts collections by id (it does not know names); the route names them with one batched lookup, and collections that share a name (in different workspaces) are one value, because `collection:` matches by name and a count should be what the refinement returns.
- `SearchIndex` gains `facets(query, filter, options)`. It takes no ranking profile (counting has no ranking), and `collection` is returned whole so the route can merge before it takes the top values. The method is part of the port, so every engine adapter implements it.
- Absent `facets`, nothing is counted and nothing extra is queried.

*Cost, measured* (`pnpm --filter @quill/server bench:search`, 50,000 documents in 20 workspaces, the caller reads two of them, on a heavily loaded developer machine): `facets=tag,status,collection` took a median of 109 to 149 ms for queries matching 625 to 5,000 documents, and 247 ms for a text query matching the whole readable set through the typo arm (`runbook`; its page took 565 ms in the same run). That is above 100 ms, and about the cost of the page of the same query. The statement itself is 15 to 50 ms; the rest is the permission walk (about 26 ms, done once by the search and once more by the facets) and the trigram arm. The route runs the page and the facets concurrently, so the wall-clock cost is less than the sum, but the load on the database is doubled. The cheapest mitigation, not applied: resolve the visible documents once per request and share them between the page and the facets (about 26 ms and one fewer round trip); beyond that, ask for facets only on the first page and lazily (when the filter panel opens). Correctness is not capped anywhere.

*Follow-up, 2026-10-17: the visibility is resolved once per request.* The mitigation above is applied. `SharedVisibility` (a small handle holding the caller's `VisibilityFilter`, made by `shareVisibility`) is passed as `visibility` in the options of both `search` and `facets`, and `currentWorkspaceId` is now a `facets` option too, so both walk workspaces in the same order. `PostgresSearchIndex` keeps what each batch resolved to against the handle (the in-flight promise, so the page and the facets running together wait on one walk), in a `WeakMap`: it lives as long as the request and is never a cache across requests, so a changed permission is seen by the next one. A handle is used only for the filter it was made for; offered with another caller's filter it is ignored and the index resolves afresh, so it can neither widen nor narrow anyone's visibility. Without a handle behaviour is exactly as before. The route builds one handle per request and the response is unchanged. Measured on the same corpus (median of five, loaded machine, three runs): the walk for a member of two workspaces is 35 to 63 ms, and page plus facets asked together went from 89 to 209 ms unshared to 70 to 156 ms shared for queries matching 625 to 5,000 documents, a saving of about one walk (15 to 60 ms). A query that matches the whole readable set through the typo arm (`runbook`) is bounded by the page statement itself (about 280 to 420 ms) and gains nothing measurable.

**Alternatives considered (tags, properties and facets).**

- *Store only `tags` and expand at query time* (`tag LIKE 'area/%'`). Rejected: not indexable, and it makes `area` match `area/billing` by a pattern rather than by a fact.
- *Make every front-matter key searchable by its own name.* Rejected: front matter is open (ADR-005), so such filters would collide with core keys and with each other, and suggestions would leak whatever keys authors invented. `prop:` is explicit; declarations add names deliberately.
- *Facet counts that include the OR widening.* Rejected, as above.
- *Count in the application over fetched hits.* Rejected: it would count only a page, and fetching everything to count it is the N+1 of search.

**Consequences (tags, properties and facets).** `SearchIndex` gains a method; `IndexableDocument` is version 3; `tag:` is now containment over paths, so a tag written with surrounding space or doubled separators is the tag it normalises to. A row's properties appear after its next publish or `quill reindex`. Facet values cost one more statement per batch of workspaces when asked for.

## Amendment, 2026-12-14: other names (`aliases`)

**Context.** A documentation set rules one word for each topic and uses it on every page, but readers search with the words they already know: "channel manager" for the page titled "Peers and adapters". Synonyms per page are the common answer: a real sourced documentation repository of about 440 pages carries them as `aliases` in front matter, and holds Quill's search to a set of reader questions.

**Decision.** A document's `aliases` front matter, a string or a list of strings, is read by `extractAliases` (trimmed, case-insensitively unique, at most 20 of at most 200 characters each) and indexed at the title's weight A, so a synonym finds the page as readily as its title does. `IndexableDocument` is version 4, and `SearchHit` carries the aliases. A result whose title holds none of the words searched for, and that an alias does hold, says "Also called <alias>" (`alsoCalled`), so the reader sees why the page is there; the page itself keeps the ruled word.

`aliases` is a convention search reads, not a core field (ADR-005): it is not validated, and it still appears among the properties `prop:` asks about.

**Alternatives considered.**
- *A synonym dictionary in PostgreSQL's text search configuration.* Rejected: it is per instance rather than per page, needs a database administrator to change, and would make "channel" mean "adapter" in every document, not only the one that names it.
- *Aliases as headings (weight B).* Rejected: a synonym names the whole page, so it should rank as its title does.

**Consequences.** Migration `0035_document_search_aliases` adds the column and rebuilds the generated vector and its GIN index. A row indexed at an earlier version has no aliases until its next publish or `quill reindex`.

## Amendment, 2026-12-14: declared properties

**Context.** `prop:state=proposed` works, but nobody types it. A documentation set that records a page's lifecycle as `state`, its kind as `kind` and its subject as `area` wants readers to search `state:proposed`, and to see those values counted beside the results as tags and statuses are. The 2026-10-17 amendment left this for "a later layer of declarations". This is that layer. The owner chose that both the organisation and each workspace can declare properties: flexible where it can be, without costing anything out of the box.

**Decision.** A *declared property* makes a front-matter key searchable by its own name and, optionally, countable as a facet.

- **A declaration** is `{ name, label, facet }`. `name` is the front-matter key, folded as `extractProperties` folds keys: a lower-case letter, then up to 63 lower-case letters, digits, `-` or `_`. It is never the name of a filter the language already has (`title`, `tag`, `owner`, `status`, `collection`, `in`, `by`, `team`, `prop`). `label` is what people see ("State"), 1 to 40 characters. `facet` says whether results are counted by it.
- **Who declares.** The organisation's settings and each workspace's settings each hold at most 20 (`searchProperties`, optional in both, so every settings file written before reads as it did). A search uses the organisation's declarations and then the current workspace's. A workspace can add names, but it cannot relabel or re-facet one the organisation has declared: the organisation's wins. There is no merging across every workspace the caller may read. That would cost a settings read per workspace on every search, and it would show the names one workspace chose to readers elsewhere.
- **A name means one thing everywhere.** `state:proposed` is exactly `prop:state=proposed`: front matter `state` holds `proposed`, in whichever workspace the document is. Declarations decide which names the search box reads as filters, which are counted, and what they are called. They never decide what a filter matches, so two scopes cannot disagree about a result, and the engine needs nothing new to filter.
- **Parsing.** `parseQuery(text, { properties })` reads `name:value`, for a declared name, as the `prop` filter `name=value`, and `serializeQuery(query, { properties })` writes such a filter back in the short form. Undeclared, `state:proposed` stays the plain term it always was. Filter keys may now hold digits, `-` and `_` after the first letter, which changes nothing for undeclared text, since only a known key makes a filter.
- **Facets.** `GET /api/search` reads `facets` as the built-in facets and the names of declared properties whose `facet` is set. At most 4 property facets are counted. A name that is not a declared, faceted property is a `400`. The engine's `facets` takes `properties`, the keys to count, and answers `properties: { <key>: FacetCount[] }`. The values are the folded values the index stores, so a refinement's count is what the filter returns. In PostgreSQL each is one more grouping of the same materialised rows (`jsonb_array_elements_text(properties -> key)`): the matching documents are still read once per batch, however many facets are asked for.
- **What the page is told.** `GET /api/search/properties?workspace=` answers the declarations in effect: organisation first, then the workspace's, with `facet` cleared after the fourth faceted one. The web reads chips, refinements and the filter list from it, so the box, the chips and the server parse the same text the same way.
- **Privacy.** A declared filter is a `prop:` filter, so it is for signed-in callers only, as `prop:` is. The public site reads no declarations, so `state:proposed` is a plain term there.

**Cost.** Nothing is counted unless it is declared and asked for. Every search reads the two settings files, together: measured over the filesystem content store (median of 500 reads, on a loaded developer machine), 0.14 ms when neither file exists and 1.1 ms (p95 1.3 ms) when both declare properties, against a search page of 70 to 150 ms. Counting a declared facet adds one grouping of the rows the request has already matched, in the same statement, so the index is not read again.

**Alternatives considered.**
- *Every front-matter key as a filter.* Rejected for the reasons the 2026-10-17 amendment gives: collisions, and suggestions leaking keys authors invented.
- *Declarations from the organisation only.* Rejected by the owner: a workspace, or a repository a workspace is synced from, describes its own documents.
- *Declarations merged across every readable workspace.* Rejected: a settings read per workspace on every search, and it exposes one workspace's vocabulary to readers of another.
- *A declared name mapping to a different front-matter key.* Rejected for now: the name already is the key in every case known, and a mapping would let `state:` mean two things in two workspaces.

**Consequences.** `FacetCounts` gains `properties`, and every engine adapter counts them. `parseQuery` and `serializeQuery` take the declarations, so every caller that reads a query on behalf of a person passes them. The source manifest (ADR-061) may later carry a sourced workspace's declarations, written into its workspace settings by the sync. Suggestions for a declared property's values are a follow-up: until then, its facet offers them.

## Amendment, 2026-12-14: archived pages, pages that no longer apply, and built-in kind and audience

**Context.** A reader searching a documentation set asks "is this still true?". A page archived because it no longer describes how the product works should not be found by a search that did not name it, and a page that was superseded should say so where it is found, with the page to read instead. Declared properties (above) left kind and audience for an administrator to declare, and every administrator would declare the same two.

**Decision.**
- **Archived pages are left out by default.** `archivedPolicy` (`@quill/search`) reads the parsed query: unless it says `archived:include`, or asks for `status:archived`, the service adds `-status:archived` before any engine is asked, so every engine applies one reading of "archived" inside its own query. A page is archived when its front matter says `status: archived`, which the index holds as `status` (a source-removed page leaves the index altogether). `archived` is a filter key the language reads and the service consumes; an engine's predicate for it restricts nothing. Another positive `status:` leaves nothing archived to count.
- **The reader is told what was left out.** `GET /api/search` answers `archivedHidden`, the number of archived pages the same query matches, only when `facets` is asked for (the first page) and the number is not zero. It is counted through the caller's visibility like every facet, so it never counts a page the reader may not read.
- **A hit says it no longer applies.** `SearchHit` carries `status`, `lifecycle`, `supersededBy` and `supersededOn`; the index row holds the last two as nullable columns (migration `0036_document_search_superseded`, no `IndexableDocument` version change, as for `lifecycle`: a row written earlier has neither until its next publish or `quill reindex`). The response's `deprecated` is null for any other lifecycle, and for a deprecated page is `{ supersededOn, replacement }`: the day only when it is a real date, the replacement only when the reader may open it, resolved through the same path as the superseded banner (`readableDocuments`, ADR-046).
- **Kind and audience are built in.** `audience` and `type` (labelled "Audience" and "Kind") are declared properties in every search, counted, beneath the organisation's and the workspace's declarations: either can relabel, stop counting or take over the name. They are the first to stop being counted when four other properties are. A page carries them as front matter `audience` (an unmodelled key, indexed as a property) and `type` (a core field the index also holds as a property).

**Consequences.** `type:` and `audience:` are now read as filters in every signed-in search; text that used them as plain words is filtered by them instead. The public site reads no declarations and no archived filter beyond the default exclusion.

## Amendment, 2026-12-14: ranking a widened question, suggestions and manifest declarations

**Context.** A documentation set of about 440 pages holds search to 27 reader questions, each typed as a sentence ("What happens when two guests are double booked?"). Run against this engine, three of them missed: the answering page was below the first three results. A sentence reaches the OR widening, and `ts_rank_cd` rates how densely the matched words sit together, not how many of the question's words a page holds. A page that says "platform" or "booking" many times beat the page that names both "double" and "booking" in its other names.

**Decision.**

- **Coverage on the widened arm.** The score of a document on the OR arm is multiplied by the share of the question's meaningful words it matches. A word with an empty `tsquery` (a stop word) counts in neither the numerator nor the denominator. The AND arm needs nothing: every document in it holds every word. A single-word query is untouched.
- **Suggestions for a declared property's values.** `GET /api/search/suggestions?field=` takes a declared property's name as well as the built-in filters. The values are those the index holds for that key, offered only from documents the caller may read, by the same walk and the same ranking as `tag`. A name that is neither a filter nor declared is a `400` (`unknown_field`). `SearchIndex.suggest` takes `field: 'property'` with the key in `property`, bound as a parameter. The search box completes `state:` once `state` is declared.
- **Declarations in the source manifest.** An entry of the manifest (ADR-061) may carry `searchProperties`, the same `{ name, label, facet }` the settings hold, checked by the same rules (the name pattern, 20 at most, no duplicates, a label of 1 to 40 characters). The sync records them in the layout record, so a repository that carries its own metadata also says which keys search reads, and no migration is needed. A search from the workspace reads the organisation's declarations, then the manifest's, then the workspace's own settings; the first to declare a name wins. The manifest's list is as the last sync recorded it. When a manifest declares them, the layout fingerprint changes, so the next sync records them; a manifest that declares none keeps its fingerprint.

**Alternatives considered.**

- *Match every question word (AND only).* Rejected: a question has words no page holds ("happens", "guests"), and an AND over all of them finds nothing.
- *Strip question words (a stop list of our own).* Rejected: it is a second language to maintain; coverage over the engine's own stop words does the same without one.
- *Write the manifest's declarations into the workspace's settings file.* Rejected: it overwrites what a person saved there and makes a revision for a sync's every change. A layer read in order does neither.

**Consequences.** The 27 questions are a test (`reader-questions.integration.test.ts`) against PostgreSQL, with pages carrying `kind`, `area`, `state` and `audience`. A page that stops answering its question fails it, and the fix is the page's title, its `aliases` or its words. Each widened query costs one `@@` per question word per candidate document, over the documents the first arm already selected. A layout recorded before this amendment reads as declaring none until its next sync.

*Addition, same day.* The search box also offers a declared property's name as a half-typed word is read (`sta` offers Status, then State), after the built-in filters and never under the name of one the language already has. Choosing it writes `state:`, and its values are offered next.

## Amendment, 2026-12-14: rows written by an older projection are rebuilt without a command

**Context.** Raising `INDEXABLE_DOCUMENT_VERSION` adds something to a row (version 5 added what `type:` reads), and a document published before it lacks that until it is published again or `quill reindex` is run. Nobody should have to remember to run it after an upgrade.

**Decision.** The server runs a sweep, `reindexStale` (`apps/server/src/jobs/reindex-stale.ts`), once at start and then every ten minutes on the job runner. It reads the ids of `document_search` rows whose `index_version` is below this build's, 100 at a time by keyset on `document_id`, and rebuilds each through `indexDocument`, the function the publish consumer and `quill reindex` run. It is level-triggered: it keeps no record of what it did, so a run cut short by a restart is finished by the next one, and a row that is current is never read past the one query that finds nothing. Memory is one page of ids. Documents are rebuilt one at a time so a sweep does not crowd the connection pool. A document that fails is logged and left for the next run, and the walk moves past it. A run that finds work logs the number rebuilt and failed. Start-up does not wait for the first walk.

**Alternatives considered.**

- *A migration that rebuilds.* Rejected: a migration has no content store, and a rebuild is a render's worth of reads per document.
- *Rebuild every row at every start.* Rejected: it costs a content-store read per document on every restart for rows already current.

**Consequences.** `quill reindex` stays, for a rebuild that is not about the version (a changed ranking column, a consumer switched off). Rows a build adds a column to are filled in within minutes of the first start on that build, and search results for them are incomplete until then. A row that no longer has published content is removed by the sweep, as `quill reindex` removes it.
