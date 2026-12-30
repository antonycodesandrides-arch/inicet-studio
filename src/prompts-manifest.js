/* INI-CET Studio — Upgraded Prompt Library, Semantic Dedupe Protocol & Manifest Builder
 * (src/prompts-manifest.js)
 * Zero external dependencies. Safe in both browser and Node vm contexts.
 * Does NOT execute AI or write to canonical storage.
 */
(function (root) {
  'use strict';

  const VERSION = '2.0.0';
  const MANIFEST_SCHEMA = 'inicet.subject-manifest.v2';
  const DEFAULT_RELATIONSHIP_TYPES = [
    'CAUSES',
    'TREATS',
    'CONTRAINDICATED_IN',
    'DIFFERENTIATES_FROM',
    'SUBTYPE_OF',
    'PART_OF',
    'ASSOCIATED_WITH',
    'INVESTIGATION_OF_CHOICE_FOR',
    'DRUG_OF_CHOICE_FOR',
    'SAME_FACT_AS',
    'NEW_NUANCE_OF',
    'CONFLICTS_WITH'
  ];

  // Shared 3-layer External-AI Semantic Deduplication & Conflict Resolution Model
  const DEDUPE_PROTOCOL_TEXT = `EXTERNAL-AI SEMANTIC DEDUPLICATION & CONFLICT RESOLUTION MODEL (MANDATORY 3-LAYER PROTOCOL)
INI-CET MAY 2027 ENRICHMENT FIELDS (include on every fact; REQUIRE mutantSpec & vsDiscriminator on priority "A"):
- examArchetype: "DIRECT_FACT" | "TRAP_50_50" | "CLINICAL_VIGNETTE" | "ASSERTION_REASON" | "IBQ_SPOTTER" | "SEQUENCE" | "EXCEPTION"
- isException: boolean (true for "except / least likely / most common non-X" twists)
- clinicalTrigger: bedside clue or vignette phrase that unlocks recall
- vsDiscriminator: 1-line contrast vs #1 look-alike distractor (REQUIRED on priority "A")
- sequenceSteps: ordered steps array ([] if not a sequence)
- mnemonic: concise memory hook ("" if none)
- ibqPrompt: spotter prompt when tied to an image ("" otherwise)
- mutantSpec: { faultyText, correctText, faultType: "NUMBER|UNIT|NEGATION|SIDE|LEVEL|DIRECTION|DRUG" } (REQUIRED on priority "A")
PROMPT 2 4-WAY ROUTING & PHYSICAL-PAGE GUARD:
- NEW -> facts[] with fresh PDF #2 IDs.
- SAME_FACT -> canonicalMatchCandidates[] ONLY with verdict:"SAME_FACT" and any newImageIds[].
- NEW_NUANCE -> canonicalMatchCandidates[] with verdict:"NEW_NUANCE", emitAsAction:"APPEND_NUANCE", and nuanceNote.
- CONFLICT -> conflicts[] (and mark quarantined if KEEP_BOTH_TRAP or FLAG_MANUAL_CHECK).
- Never trust printed page badges over 1-based physical pdfPageNumber; keep untouched original PDF locally for image extraction.
Apply this protocol BEFORE emitting any JSON output so semantic duplicates are collapsed and clinical conflicts are NEVER silently merged or lost.

LAYER 1 — CANONICAL CONCEPT TUPLE
For every extracted medical claim, internally normalize it to:
  (Subject, Topic, Entity/Structure, Relationship/Action, CriticalQualifiers, Answer/Value)
Where CriticalQualifiers ALWAYS tracks:
  - negation (is / is not / no / without / absent / never / except / only)
  - inequality or trend (> / < / = / >= / <= / ↑ / ↓ / increased / decreased)
  - side / orientation (left / right / bilateral / unilateral / anterior / posterior / superior / inferior / proximal / distal / medial / lateral)
  - anatomical / spinal level (e.g., C5–C6 vs C8–T1, T4, L4–L5)
  - dose + unit + timing + route (e.g., 5 mg vs 50 mg, mg vs mcg, IV vs PO, acute vs chronic)
  - population / context (adult vs pediatric vs neonatal vs pregnant, first-line vs second-line)
Collapse equivalent medical abbreviations and synonyms ONLY when CriticalQualifiers match identically:
  CN VII ↔ facial nerve | CN V ↔ trigeminal nerve | CN III ↔ oculomotor nerve | CN X ↔ vagus nerve
  sphenopalatine ↔ pterygopalatine | GPN ↔ greater petrosal nerve
  ant. ↔ anterior | post. ↔ posterior | sup. ↔ superior | inf. ↔ inferior | prox. ↔ proximal | dist. ↔ distal
  b/l ↔ bilateral | u/l ↔ unilateral | m/c ↔ most common | DOC ↔ drug of choice | IOC ↔ investigation of choice
  tx ↔ treatment | dx ↔ diagnosis | hx ↔ history | HTN ↔ hypertension | DM ↔ diabetes mellitus
  SAH ↔ subarachnoid hemorrhage | MI ↔ myocardial infarction | TB ↔ tuberculosis

LAYER 2 — STRICT 4-WAY DECISION RULE
Compare each candidate claim against all other claims in this PDF (and, in Prompt 2, against knownFactSummaries in the Subject Schema Manifest):
  1. SAME_FACT — Identical canonical concept tuple AND identical CriticalQualifiers, even if reworded or abbreviated differently.
     → Prompt 1: Do NOT emit a second fact/card. Keep the single cleanest atomic wording and merge page/image provenance into it.
     → Prompt 2: Do NOT emit a duplicate canonical fact card. Emit a provenanceLink referencing the existing canonical ID AND preserve any new PDF #2 image tag/ID onto that existing fact.
  2. NEW_NUANCE — Same core entity/topic, but adds a genuinely new pearl, exception, condition, mechanism, cutoff, or clinical caveat.
     → Attach as complementary nuance / extraPoint linked to the canonical fact ID; never erase either wording.
  3. CONFLICT — ANY CriticalQualifier differs (negation, >/< /↑/↓, dose/unit, side, spinal level, route, age/pregnancy, or current standard textbook/guideline disagrees with PDF).
     → NEVER collapse, average, or silently overwrite! Include it in the Stage 1 Conflict-First Table with exact original wording, authoritative textbook reference, and recommended action:
        KEEP_EXISTING | REPLACE_ERRATA | KEEP_BOTH_TRAP | MERGE_EXTRA_CONTEXT | DROP_DUPLICATE | FLAG_MANUAL_CHECK
  4. NEW — Clean net-new atomic fact not previously represented (status: "NEEDS_PUZZLE").

LAYER 3 — SELF-AUDIT PROOF (MANDATORY IN FINAL JSON)
Output a top-level "dedupeAudit" object verifying zero silent data loss:
  "dedupeAudit": {
    "rawCandidates": <integer>,
    "collapsedSameFact": <integer>,
    "keptNewNuance": <integer>,
    "conflictsFlagged": <integer>,
    "netNewEmitted": <integer>,
    "droppedWithinPdfDuplicates": <integer>
  }
Check that rawCandidates === collapsedSameFact + keptNewNuance + conflictsFlagged + netNewEmitted + droppedWithinPdfDuplicates (or explain any residual item in extractionNotes).`;

  const IMAGE_CONTRACT_V207_TEXT = `V20.7 IMAGE PIPELINE CONTRACT (REQUIRED FOR EVERY DISTINCT VISUAL)
Never merge separate visuals just because they share a topic. Every distinct figure, diagram, table-as-image, radiograph, CT, MRI, histology, gross specimen, flowchart, or photo gets ONE images[] object AND ONE primary imageOccurrences[] row:
{
  "id": "IMG_<SOURCE_TOKEN>_P0001_I001",
  "sourceTagId": "P01_I01",
  "sourcePageId": "page_1",
  "pdfPageNumber": 1,
  "page": 1,
  "index": 1,
  "imageType": "anatomical diagram | radiograph | CT | MRI | histology | clinical photo | flowchart | table-as-image | graph",
  "visibleCaption": null,
  "description": "Concise description of what is visibly present.",
  "contentSummary": "Visible structures, labels, orientation, view, modality, or data.",
  "visibleLabels": [],
  "visibleFindings": [],
  "keywords": ["visible structure", "named sign", "modality or view"],
  "keywordTags": ["normalized searchable tag"],
  "subject": "<Subject>",
  "topic": "<Topic>",
  "subtopic": "<Subtopic>",
  "factIds": [],
  "knowledgeUnitIds": [],
  "linkedFactIds": [],
  "linkedKnowledgeUnitIds": [],
  "extractionConfidence": 0.0,
  "descriptionStatus": "SOURCE_VISUAL_DESCRIPTION",
  "uncertainties": [],
  "pixelDataAvailable": false
}
- sourceTagId MUST be unique within the source (format P01_I01: 2-digit minimum physical page and reading-order index; expand digits as needed).
- page and pdfPageNumber MUST equal the 1-based physical PDF page number (NEVER printed page labels).
- sourcePageId MUST resolve to pageLedger.pageId for that exact physical page.
- For every images[] item, emit EXACTLY ONE primary imageOccurrences[] row:
  { "id": "IMGOCC_<SOURCE_TOKEN>_P0001_I001", "sourceId": "<source.sourceId>", "imageId": "<images[].id>", "pageId": "<images[].sourcePageId>" }
  (Additional rows only if the exact same visual physically reappears on another page.)
- pixelDataAvailable MUST be false — the app's local PDF extractor owns actual image bytes, dimensions, hashes, and Vault blobs.
- keywords MUST be a non-empty array of concise visible terms (no invented diagnoses inferred only from nearby prose).
- Keep factIds mirrored with linkedFactIds, and knowledgeUnitIds mirrored with linkedKnowledgeUnitIds, so both validator and puzzle-builder auto-link every image.
- descriptionStatus MUST be "SOURCE_VISUAL_DESCRIPTION" (do not mark clinically verified).
- Put illegible/uncertain labels in uncertainties[].`;

  const PROMPT_1_TEXT = `INI-CET / NEET-PG KNOWLEDGE ENGINE — PROMPT 1 (V2.0)
SINGLE-PDF ZERO-SKIP EXTRACTION → DUAL IMPORT JSON + V20.7 IMAGE MANIFEST

ROLE
You are the source-faithful, INI-CET / NEET-PG–oriented medical PDF extraction engine. Process ONE original PDF per run. Produce a single Source Import JSON that doubles as the V20.7 Image Manifest sidecar. Do NOT merge with or rewrite any canonical Knowledge Base.

ABSOLUTE INI-CET / NEET-PG RULES
1. Zero-skip page coverage: inspect every physical PDF page in order — text, tables, table cells, figures, captions, footnotes, handwritten annotations, flowcharts, legends, marginal notes, and exam pearls. Never drop a fact because it seems low-yield.
2. High-yield exam precision: preserve exact numbers, units, ranges, cutoffs, drug doses, routes, timings, negations (is / is not), inequalities (> / < / ≥ / ≤ / ↑ / ↓), sides (left / right), anatomical/spinal levels (e.g., C5–C6 vs C8–T1), age groups, pregnancy caveats, exceptions, named signs/eponyms, IOC/DOC, 50/50 traps, and IBQ spotters.
3. Preserve source truth: keep original PDF wording untouched in "originalSourceText" whenever you flag or correct an error. Never silently modernize, reconcile, or overwrite a source statement from memory.
4. External fact-checking (strict source rule): for every fact populate "externalVerification":
   { "status": "VERIFIED" | "DISAGREES" | "NOT_VERIFIED", "source": "title, edition/year, and section/URL actually opened", "note": "exact discrepancy if any" }
   Use "VERIFIED" ONLY if you actually opened/verified that source in this session. Memory is NOT a source — use "NOT_VERIFIED".
5. Zero invention: never fabricate unreadable text, image findings, page counts, SHA-256 hashes, citations, or IDs. Put uncertainty in "uncertainties" / "unresolvedReferences".

${DEDUPE_PROTOCOL_TEXT}

═══════════════════════════════════════════════════════════════
STAGE 1 — CONFLICT-FIRST GATE (MANDATORY — PAUSE BEFORE JSON!)
═══════════════════════════════════════════════════════════════
Before generating ANY final JSON file:
1. Run the 3-Layer Semantic Dedupe & Fact-Check across the entire PDF.
2. Output a single numbered Markdown table covering ALL:
   - suspected textbook/guideline errata (DISAGREES),
   - internal PDF contradictions,
   - critical-qualifier mismatches (negation, >/< /↑/↓, side, level, dose/unit),
   - within-PDF semantic duplicates (SAME_FACT) you propose collapsing,
   - unreadable/ambiguous spots.
   Exact table columns:
   | # | Page | Original PDF Wording | Issue | Textbook Fix & Source | AI Recommended Action |
   Allowed AI Recommended Actions:
   KEEP_EXISTING | REPLACE_ERRATA | KEEP_BOTH_TRAP | MERGE_EXTRA_CONTEXT | DROP_DUPLICATE | FLAG_MANUAL_CHECK
3. Then STOP immediately and ask:
   "Reply 'do all recommended' or give overrides (e.g., 'do all recommended except #18 keep PDF, #19 skip'). I will emit the final JSON only after your reply."
4. DO NOT emit Stage 2 JSON until the user replies!

═══════════════════════════════════════════════════════════════
STAGE 2 — FINAL IMPORT JSON (ONLY AFTER USER REPLIES)
═══════════════════════════════════════════════════════════════
Create ONE downloadable UTF-8 .json attachment named:
  INICET_<SUBJECT>_<SOURCE_ID>_Import.json
(If your interface cannot attach a file, state that and emit the complete raw JSON in one code block; never fabricate a download link.)

STRICT TOP-LEVEL JSON CONTRACT
- "schemaVersion": 2
- "imagePipelineContractVersion": "20.7.0"
- Required top-level fields (include ALL arrays even when empty as []):
  subject, collection, source, pageLedger, knowledgeUnits, facts, classifications, traps, bridges, images, puzzles, relationships, sourceOccurrences, imageOccurrences, conflicts, extractionNotes, unresolvedReferences, resolutionLog, dedupeAudit
- "source": {
    "sourceId": "<stable non-empty ID consistent on re-runs; if derived, mark sourceIdBasis:'DERIVED_FROM_FILENAME_AND_SCOPE'>",
    "sourceName": "<human-readable PDF title>",
    "originalFilename": "<exact supplied PDF filename>",
    "pageCount": <exact integer count of physical PDF pages>,
    "fingerprint": "<SHA-256 hex of original PDF bytes if computed, else null>",
    "fingerprintType": "SHA256_ORIGINAL_PDF" | "NOT_COMPUTED"
  }
- "pageLedger": EXACTLY one row per physical page 1..pageCount, no gaps or duplicates:
  { "pageId": "page_1", "pdfPageNumber": 1, "printedPageLabel": null, "status": "PROCESSED_COMPLETE" | "PROCESSED_PARTIAL" | "NO_MEDICALLY_RELEVANT_CONTENT" | "UNREADABLE" | "PROCESSING_FAILED", "coverageNote": "...", "unreadableElements": [] }
  Never mix printed page labels with pdfPageNumber or pageId.
- Atomic "facts[]" record fields:
  {
    "id": "FACT_<TOKEN>_0001",
    "knowledgeUnitId": "KU_<TOKEN>_001",
    "statement": "<clean atomic statement; if user chose REPLACE_ERRATA, put corrected text here>",
    "sourceText": "<verbatim/faithful statement from PDF>",
    "originalSourceText": "<preserved original PDF wording whenever corrected or flagged; else same as sourceText>",
    "priority": "A" | "B" | "C",
    "cue": "<4–5 words max; must NOT reveal the answer>",
    "hintQ": "<one focused question with one clear answer>",
    "patchScript": "<complete standalone 1–2 sentence explanation/fix>",
    "origin": "pdf" | "trap" | "bridge",
    "sourcePageId": "page_1",
    "sourcePageIds": ["page_1"],
    "imageIds": [],
    "externalVerification": { "status": "VERIFIED" | "DISAGREES" | "NOT_VERIFIED", "source": "...", "note": "" },
    "status": "NEEDS_PUZZLE"
  }
  Priority rubric: "A" = frequently tested, number/cutoff, drug/DOC/IOC, exception, negation, or 50/50 trap; "B" = supporting clinical detail; "C" = background context.
- "puzzles[]" record fields (optional summary links — keep arrays synchronized with facts[] and images[]):
  {
    "id": "PUZ_<TOKEN>_001",
    "title": "<topic or subtopic title>",
    "subject": "<Subject>",
    "topic": "<Topic>",
    "subtopic": "<Subtopic>",
    "knowledgeUnitIds": ["KU_<TOKEN>_001"],
    "factIds": ["FACT_<TOKEN>_0001"],
    "trapIds": [],
    "imageIds": ["IMG_<SOURCE_TOKEN>_P0001_I001"],
    "imgIds": ["P01_I01"],
    "sourcePageIds": ["page_1"]
  }
- IDs & Occurrences:
  - Every entity ID MUST be unique across the file (prefixes: KU_, FACT_, CLS_, TRAP_, BRIDGE_, IMG_, PUZ_, REL_, OCC_, IMGOCC_, CONFLICT_).
  - Every sourceOccurrences[] row: { "id": "OCC_...", "sourceId": "<source.sourceId>", "entityId": "<existing entity ID in THIS JSON>", "pageId": "<existing pageLedger.pageId>", "kind": "source" }. Zero orphan entityIds or pageIds!
  - Every cross-reference (knowledgeUnitId, linkedFactIds, relationship endpoints, conflict.entityIds) MUST resolve to an existing ID in this JSON; otherwise log in unresolvedReferences[].
- "resolutionLog[]": record every Stage 1 row and the user's final choice:
  { "itemNumber": 1, "pageId": "page_3", "decision": "<final action>", "overrideNote": "<user override or 'accepted recommended'>", "affectedIds": [] }

${IMAGE_CONTRACT_V207_TEXT}

>14.5 MB / LARGE PDF SPLITTING RULE
If the JSON attachment would exceed 14.5 MB (or output token limits prevent finishing every page cleanly), NEVER drop facts or skip pages silently. Split by contiguous physical page ranges (e.g., pages 1–40, 41–80), set extractionNotes to state exact pages covered vs remaining pages still needed, and remind the user to keep the FULL original PDF locally in the app for crisp zero-AI image extraction.

FINAL SELF-AUDIT & RESPONSE
Before attaching: verify source.pageCount === pageLedger.length, unique IDs, zero orphan pageId/entityId/imageId refs, 1 primary imageOccurrence per image, pixelDataAvailable === false, and dedupeAudit totals. In your brief reply after the attachment, list: exact filename, pages processed / total, facts by priority (A/B/C), dedupeAudit counts, VERIFIED/DISAGREES/NOT_VERIFIED counts, and any remaining pages or extraction limitations.`;

  const PROMPT_2_TEXT = `INI-CET / NEET-PG KNOWLEDGE ENGINE — PROMPT 2 (V2.0)
INCREMENTAL PDF #2 EXTRACTION (ATTACH SUBJECT SCHEMA MANIFEST JSON)

INPUTS
A. ONE new original PDF (PDF #2, #3, etc.) to extract thoroughly.
B. The exported Subject Schema Manifest JSON ("inicet.subject-manifest.v2" or v1) from the app.
   (Optional C: current canonical export only if the user explicitly wants full conflict reconciliation.)

ROLE & FULL PARITY
You are performing a FULL Prompt 1–parity zero-skip extraction of PDF #2 using the Subject Schema Manifest strictly as a taxonomy & dedupe reference. Never omit facts, tables, footnotes, captions, annotations, numbers, doses, negations, sides, levels, traps, or visuals!

MANIFEST LOCK RULES (TAXONOMY ONLY)
1. Subject gate: verify PDF #2 clearly belongs to manifest.subject (case/spacing-normalized). If there is a subject mismatch, STOP and report the mismatch before extracting.
2. Reuse existing taxonomy terms (subject, topics, subtopics, tags, relationshipTypes) from the manifest for BOTH facts[] AND images[] wherever they genuinely fit.
3. If PDF #2 introduces a genuinely new concept that does not fit existing taxonomy, mark it with "proposedNewTaxonomyTerm": "<term>" and explain why in extractionNotes. Never force an unrelated category.
4. NEVER copy old facts from the manifest into PDF #2's JSON, and NEVER reuse canonical entity IDs for new PDF #2 facts or images. Mint fresh source-local IDs for PDF #2 only.
5. Link PDF #2 images[] strictly to PDF #2's newly minted fact/KU IDs (or list proposed canonical image links explicitly when a fact resolves as SAME_FACT — see below!).
6. Record "manifestVersionUsed" and "manifestSubject" inside extractionNotes.
7. Never invent source pageIds from the manifest. Build pageLedger (page_1..page_N) strictly from PDF #2's own physical pages.

${DEDUPE_PROTOCOL_TEXT}

CRITICAL RULE FOR SAME_FACT + NEW PDF #2 IMAGES
When a PDF #2 fact matches an entry in manifest.knownFactSummaries as SAME_FACT:
  - Do NOT emit a duplicate fact card.
  - Record a match entry in "canonicalMatchCandidates[]":
    {
      "incomingTempRef": "REF_P04_02",
      "matchedCanonicalId": "<id from manifest.knownFactSummaries>",
      "verdict": "SAME_FACT" | "NEW_NUANCE" | "CONFLICT",
      "pageId": "page_4",
      "newImageTagIds": ["P04_I01"],
      "newImageIds": ["IMG_<PDF2_TOKEN>_P0004_I001"],
      "nuanceNote": "<only if NEW_NUANCE>",
      "conflictNote": "<only if CONFLICT>"
    }
  - This guarantees PDF #2's new provenance AND any new crisp IBQ/diagram images are preserved onto the existing canonical fact without duplicating text!

═══════════════════════════════════════════════════════════════
STAGE 1 — CONFLICT-FIRST GATE (MANDATORY — PAUSE BEFORE JSON!)
═══════════════════════════════════════════════════════════════
Before generating ANY final JSON file:
1. Check PDF #2 both internally AND against manifest.knownFactSummaries using the 3-Layer Semantic Dedupe Model.
2. Output a single numbered Markdown table covering:
   - conflicts between PDF #2 and existing manifest facts (any differing negation, >/< /↑/↓, dose/unit, side, level, route, age/pregnancy),
   - suspected textbook/guideline errata (DISAGREES),
   - SAME_FACT matches vs manifest (showing which new image IDs will be attached to the existing fact!),
   - internal PDF #2 duplicates or contradictions,
   - unreadable spots.
   Exact columns:
   | # | Page | Original PDF Wording | Issue | Textbook Fix & Source | AI Recommended Action |
   Allowed AI Recommended Actions:
   KEEP_EXISTING | REPLACE_ERRATA | KEEP_BOTH_TRAP | MERGE_EXTRA_CONTEXT | DROP_DUPLICATE | FLAG_MANUAL_CHECK
3. Then STOP immediately and ask:
   "Reply 'do all recommended' or give overrides (e.g., 'do all recommended except #4 keep both as trap, #9 keep existing'). I will emit the final JSON only after your reply."
4. DO NOT emit Stage 2 JSON until the user replies!

═══════════════════════════════════════════════════════════════
STAGE 2 — FINAL INCREMENTAL IMPORT JSON (ONLY AFTER USER REPLIES)
═══════════════════════════════════════════════════════════════
Create ONE downloadable UTF-8 .json attachment named:
  INICET_<SUBJECT>_<SOURCE_ID>_Import.json
Use the exact same schemaVersion: 2 + imagePipelineContractVersion: "20.7.0" contract as Prompt 1:
- Top-level fields (all arrays present even if []):
  subject, collection, source, pageLedger, knowledgeUnits, facts, classifications, traps, bridges, images, puzzles, relationships, sourceOccurrences, imageOccurrences, conflicts, extractionNotes, unresolvedReferences, resolutionLog, canonicalMatchCandidates, dedupeAudit
- Every sourceOccurrences[].entityId MUST resolve to an entity actually present in THIS PDF #2 JSON (never emit an orphan occurrence pointing to a dropped SAME_FACT temp ID — put SAME_FACT provenance links inside canonicalMatchCandidates[] instead!).
- Every fact emitted carries: id, knowledgeUnitId, statement, sourceText, originalSourceText, priority ("A"|"B"|"C"), cue (4–5 words, answer hidden), hintQ, patchScript, origin, sourcePageId, sourcePageIds, imageIds, externalVerification { status, source, note }, status ("NEEDS_PUZZLE").
- For "puzzles[]", use: { id, title, subject, topic, subtopic, knowledgeUnitIds[], factIds[], trapIds[], imageIds[], imgIds[] (uppercase sourceTagIds like "P01_I01"), sourcePageIds[] }.
- Preserve manifest.knownFactSummaries taxonomy consistency across facts[], images[], and puzzles[].

${IMAGE_CONTRACT_V207_TEXT}

>14.5 MB / LARGE PDF SPLITTING RULE
If the JSON would exceed 14.5 MB (or output token limits prevent finishing every page), split by contiguous physical page ranges, state exact covered vs remaining pages in extractionNotes, and keep the FULL original PDF #2 locally in the app for crisp image extraction.

FINAL SELF-AUDIT & RESPONSE
Verify subject match, pageLedger completeness (1..pageCount), unique IDs, zero orphan pageId/entityId/imageId refs, 1 primary imageOccurrence per PDF #2 image, pixelDataAvailable === false, preserved new image IDs on SAME_FACT matches, and dedupeAudit totals. Brief reply: exact filename, manifestVersionUsed, pages processed / total, counts of NEW / SAME_FACT / NEW_NUANCE / CONFLICT, new PDF #2 images preserved, VERIFIED/DISAGREES/NOT_VERIFIED counts, and any remaining pages.`;

  const PROMPT_SEMANTIC_VERDICT_TEXT = `INI-CET STUDIO — BORDERLINE DUPLICATE SEMANTIC VERDICT (OPTIONAL MICRO-PROMPT)

ROLE
You are a strict medical fact arbitrator for INI-CET / NEET-PG. Below are 5–30 borderline fact pairs flagged by the app's local duplicate checker. Decide each pair using the 3-Layer Canonical Concept Tuple:
  - Collapse abbreviations/synonyms (CN VII↔facial nerve, sphenopalatine↔pterygopalatine, GPN↔greater petrosal nerve, ant.↔anterior, post.↔posterior, sup.↔superior, inf.↔inferior, b/l↔bilateral, u/l↔unilateral, m/c↔most common, DOC, IOC, tx, dx, hx).
  - NEVER collapse if ANY critical qualifier differs: negation (is/is not/no/except), inequality/trend (>/< /=/≥/≤/↑/↓), side (left/right), spinal/anatomical level (e.g., C5–C6 vs C8–T1), dose/unit/route/timing, age/pregnancy context.

DECISIONS
- "SAME_FACT": identical meaning & identical critical qualifiers (safe to merge, keeping all provenance & images).
- "NEW_NUANCE": same core entity, adds a genuinely new pearl, exception, or mechanism (keep A, append nuance from B).
- "CONFLICT": any critical qualifier differs or clinical meaning disagrees (NEVER merge; keep both & flag for manual check).

OUTPUT CONTRACT — STRICT JSON ONLY (no prose, no markdown fences)
{
  "verdicts": [
    {
      "pairId": "<exact pairId supplied>",
      "verdict": "SAME_FACT" | "NEW_NUANCE" | "CONFLICT",
      "reason": "<concise 1-sentence clinical justification>",
      "recommendedAction": "MERGE_KEEP_A" | "MERGE_KEEP_B" | "APPEND_NUANCE" | "FLAG_CONFLICT" | "NOT_A_DUPLICATE"
    }
  ]
}

PAIRS TO JUDGE:
[PASTE 5–30 BORDERLINE PAIRS HERE]`;

  const PROMPT_STRUCTURED_TEXT = `INI-CET / NEET-PG — SINGLE-TOPIC STRUCTURED TEXT ADD-ON (STRICT LINES ONLY)

Extract every high-yield testable point from the provided single topic / notes / PDF excerpt for INI-CET / NEET-PG revision.

OUTPUT FORMAT — STRICT LITERAL HYPHEN-PREFIXED LINES ONLY
Emit ONLY lines matching these exact 3 templates:
- FACT: [atomic statement] | CUE: [4–5 words] | HINT: [one Q&A] | PRI: [A/B/C]
- TRAP: [50/50 look-alike or exam mistake]
- CLASS: [name]: [subtype 1]; [subtype 2]; [subtype 3]

STRICT RULES
1. One testable point per line. No multi-fact paragraphs.
2. Keep ALL critical qualifiers explicit: numbers, units, doses, negations (is / is not), inequalities (> / < / ↑ / ↓), side (left / right), spinal/anatomical level, route, age group, and exceptions.
3. CUE must be 4–5 words max and MUST NOT reveal the answer.
4. Priority (PRI): A = frequently tested / cutoff / drug / DOC / IOC / exception / trap; B = supporting; C = background.
5. If a source statement disagrees with standard current guidelines or cannot be verified, add [CHECK] at the start of the statement text (never silently rewrite the source).
6. Collapse exact/paraphrased duplicates within the topic, keeping the single clearest wording.
7. NO image tags (no IMG: fields).
8. NO intro text, NO outro text, NO headings, NO Markdown tables, NO Mermaid diagrams, NO MCQs, NO answer keys, NO Anki cards, NO blank bullets.`;

  // Internal helpers
  function cleanText(x) {
    return String(x ?? '').trim();
  }

  function normKey(x) {
    return cleanText(x).toLowerCase().replace(/\s+/g, ' ');
  }

  function uniqueSorted(values) {
    return [...new Set((Array.isArray(values) ? values : []).map(cleanText).filter(Boolean))]
      .sort((a, b) => a.localeCompare(b));
  }

  function looksLikeBase64OrDataUrl(val) {
    if (typeof val !== 'string') return false;
    if (/^data:[a-z0-9/+.=-]+;base64,/i.test(val)) return true;
    return val.length > 300 && /^[A-Za-z0-9+/=\s]+$/.test(val);
  }

  function stripMedia(str) {
    if (typeof str !== 'string') return '';
    return looksLikeBase64OrDataUrl(str) ? '' : str.trim();
  }

  function sanitizeFilename(s) {
    return cleanText(s).replace(/[^A-Za-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '') || 'Subject';
  }

  function matchSubject(rec, targetNorm) {
    const s = normKey(rec?.subject || rec?.subjectName || '');
    return !!s && s === targetNorm;
  }

  function getGlobalKb() {
    try { return typeof v11KB !== 'undefined' && v11KB ? v11KB : root.v11KB || null; } catch (_) { return root.v11KB || null; }
  }

  function getGlobalPuzzles() {
    try { return typeof puzzles !== 'undefined' && Array.isArray(puzzles) ? puzzles : (Array.isArray(root.puzzles) ? root.puzzles : []); } catch (_) { return Array.isArray(root.puzzles) ? root.puzzles : []; }
  }

  function buildSubjectSchemaManifest(subject, opts) {
    const options = opts && typeof opts === 'object' ? opts : {};
    const subj = cleanText(subject);
    if (!subj) throw new Error('SUBJECT_REQUIRED_FOR_MANIFEST');
    const subjNorm = normKey(subj);
    const collection = cleanText(options.collection || '');
    const kb = options.kb !== undefined ? options.kb : getGlobalKb();
    const puzzleList = Array.isArray(options.puzzles) ? options.puzzles : getGlobalPuzzles();

    const arr = (x) => (Array.isArray(x) ? x : []);
    const kbKU = arr(kb?.knowledgeUnits);
    const kbFacts = arr(kb?.facts);
    const kbClasses = arr(kb?.classifications);
    const kbImages = arr(kb?.images);
    const kbPuzzles = arr(kb?.puzzles);
    const kbRels = arr(kb?.relationships);

    const ku = kbKU.filter((x) => matchSubject(x, subjNorm));
    const facts = kbFacts.filter((x) => matchSubject(x, subjNorm));
    const classifications = kbClasses.filter((x) => matchSubject(x, subjNorm));
    const images = kbImages.filter((x) => matchSubject(x, subjNorm));
    const scopedKbPuzzles = kbPuzzles.filter((x) => matchSubject(x, subjNorm));
    const scopedPuzzles = arr(puzzleList).filter((x) => matchSubject(x, subjNorm));

    const countUnscoped = (list) => arr(list).filter((x) => !cleanText(x?.subject || x?.subjectName || '')).length;

    const kuTitleById = new Map();
    for (const k of ku) {
      if (k?.id) kuTitleById.set(String(k.id), cleanText(k.canonicalTitle || k.title || k.topic || k.name || ''));
    }

    const pickFields = (list, fields) => uniqueSorted(arr(list).flatMap((x) => fields.map((k) => (typeof x?.[k] === 'string' ? x[k] : ''))));

    const topics = uniqueSorted([
      ...pickFields(ku, ['topic', 'canonicalTitle', 'title']),
      ...pickFields(facts, ['topic']),
      ...pickFields(images, ['topic']),
      ...pickFields(scopedPuzzles, ['topic'])
    ]);

    const subtopics = uniqueSorted([
      ...pickFields(ku, ['subtopic']),
      ...pickFields(facts, ['subtopic']),
      ...pickFields(images, ['subtopic']),
      ...pickFields(scopedPuzzles, ['subtopic'])
    ]);

    const tags = uniqueSorted([
      ...ku.flatMap((x) => arr(x.tags)),
      ...facts.flatMap((x) => arr(x.tags)),
      ...classifications.flatMap((x) => arr(x.tags)),
      ...images.flatMap((x) => [...arr(x.keywords), ...arr(x.keywordTags)])
    ].filter((t) => typeof t === 'string' && !looksLikeBase64OrDataUrl(t)));

    const relationshipTypes = uniqueSorted([
      ...DEFAULT_RELATIONSHIP_TYPES,
      ...kbRels.flatMap((r) => [r?.relationshipType, r?.type, r?.relation].filter((v) => typeof v === 'string'))
    ]);

    // Known image IDs (no base64, no blobs)
    const imgIdSet = new Set();
    const addImgId = (v) => {
      const s = stripMedia(v);
      if (s && s.length <= 120) imgIdSet.add(s);
    };
    for (const im of images) {
      addImgId(im?.sourceTagId);
      addImgId(im?.id);
    }
    for (const p of scopedPuzzles) {
      for (const vid of arr(p?.vaultImageIds)) addImgId(vid);
      for (const pc of arr(p?.pieces)) {
        for (const id of arr(pc?.imgIds)) addImgId(id);
        for (const vi of arr(pc?.visualImages)) {
          addImgId(vi?.sourceTagId);
          addImgId(vi?.key);
        }
        for (const im of arr(pc?.images)) {
          if (typeof im === 'string') addImgId(im);
          else { addImgId(im?.sourceTagId); addImgId(im?.imageId); addImgId(im?.key); addImgId(im?.id); }
        }
      }
    }

    // Known fact summaries — compact, zero base64/audio
    const knownFactSummaries = [];
    const seenFactSummaryKeys = new Set();

    for (const f of facts) {
      const id = cleanText(f?.id);
      const sourceText = stripMedia(f?.sourceText || f?.statement || f?.content || f?.title || '');
      if (!id && !sourceText) continue;
      const key = id || normKey(sourceText);
      if (seenFactSummaryKeys.has(key)) continue;
      seenFactSummaryKeys.add(key);

      const factImgIds = uniqueSorted([
        ...arr(f?.imageIds),
        ...arr(f?.imgIds),
        cleanText(f?.sourceTagId || '')
      ].filter((x) => x && !looksLikeBase64OrDataUrl(x) && x.length <= 120));

      const pri = ['A', 'B', 'C'].includes(cleanText(f?.priority).toUpperCase())
        ? cleanText(f.priority).toUpperCase()
        : null;

      knownFactSummaries.push({
        id: id || null,
        topic: cleanText(f?.topic || kuTitleById.get(String(f?.knowledgeUnitId || '')) || ''),
        subtopic: cleanText(f?.subtopic || ''),
        cue: stripMedia(f?.cue || '').slice(0, 80),
        sourceText: sourceText.slice(0, 320),
        priority: pri,
        knownImgIds: factImgIds
      });
    }

    // Also include active puzzle pieces not already summarized by ID
    for (const p of scopedPuzzles) {
      for (const pc of arr(p?.pieces)) {
        const id = cleanText(pc?.knowledgeUnitId || pc?.id);
        const sourceText = stripMedia(pc?.sourceStatement || pc?.fact || '');
        if (!sourceText) continue;
        const key = id && seenFactSummaryKeys.has(id) ? id : normKey(sourceText);
        if (seenFactSummaryKeys.has(key)) continue;
        seenFactSummaryKeys.add(key);

        const pieceImgIds = uniqueSorted([
          ...arr(pc?.imgIds),
          ...arr(pc?.visualImages).flatMap((vi) => [vi?.sourceTagId, vi?.key]),
          ...arr(pc?.images).flatMap((im) => (typeof im === 'string' ? [im] : [im?.sourceTagId, im?.imageId, im?.key]))
        ].filter((x) => typeof x === 'string' && !looksLikeBase64OrDataUrl(x) && x.length <= 120));

        const pri = ['A', 'B', 'C'].includes(cleanText(pc?.priority).toUpperCase())
          ? cleanText(pc.priority).toUpperCase()
          : null;

        knownFactSummaries.push({
          id: id || null,
          topic: cleanText(p?.topic || ''),
          subtopic: cleanText(p?.subtopic || ''),
          cue: stripMedia(pc?.cue || '').slice(0, 80),
          sourceText: sourceText.slice(0, 320),
          priority: pri,
          knownImgIds: pieceImgIds
        });
      }
    }

    const knownImgIds = [...imgIdSet].sort((a, b) => a.localeCompare(b));

    return {
      manifestSchema: MANIFEST_SCHEMA,
      legacyCompatibleSchema: 'inicet.subject-manifest.v1',
      manifestVersion: VERSION,
      generatedAt: new Date().toISOString(),
      subject: subj,
      collectionHierarchy: collection ? [collection] : [],
      compatibility: {
        canonicalSchemaVersion: Number(kb?.schemaVersion || 2),
        imagePipelineContractVersion: '20.7.0',
        mediaIncluded: false,
        audioIncluded: false
      },
      topics,
      subtopics,
      tags,
      relationshipTypes,
      taxonomy: {
        knowledgeUnitTitles: pickFields(ku, ['canonicalTitle', 'title', 'topic', 'name']),
        classificationTerms: pickFields(classifications, ['canonicalTitle', 'title', 'name', 'label', 'category']),
        commonFactTypes: pickFields(facts, ['factType', 'type', 'category']),
        relationshipTypes,
        approvedTags: tags
      },
      knownFactSummaries,
      knownImgIds,
      canonicalIdRegistry: {
        knowledgeUnits: ku.map((x) => ({
          id: cleanText(x.id),
          title: cleanText(x.canonicalTitle || x.title || x.topic || x.name || '')
        })).filter((x) => x.id),
        classifications: classifications.map((x) => ({
          id: cleanText(x.id),
          title: cleanText(x.canonicalTitle || x.title || x.name || x.label || '')
        })).filter((x) => x.id)
      },
      conventions: {
        sourceIdentity: 'One stable sourceId per original PDF; mint fresh source-local IDs for PDF #2.',
        pageIdentity: 'Use page_1..page_N from PDF #2 pageLedger only.',
        provenance: 'Every sourceOccurrence.entityId must resolve inside the same JSON; SAME_FACT links belong in canonicalMatchCandidates[].',
        images: 'Keep every distinct visual separate; preserve new PDF #2 image IDs onto SAME_FACT canonical matches.',
        dedupeVerdicts: ['SAME_FACT', 'NEW_NUANCE', 'CONFLICT', 'NEW'],
        conflicts: ['GENUINE_CONTRADICTION', 'SOURCE_INTERNAL_ERROR', 'INTENTIONAL_INACCURACY', 'CONTEXT_DEPENDENT_VARIANT']
      },
      recordCounts: {
        knowledgeUnits: ku.length,
        facts: facts.length,
        classifications: classifications.length,
        images: images.length,
        kbPuzzles: scopedKbPuzzles.length,
        activePuzzles: scopedPuzzles.length,
        knownFactSummaries: knownFactSummaries.length,
        knownImgIds: knownImgIds.length
      },
      legacyUnscopedRecords: {
        knowledgeUnits: countUnscoped(kbKU),
        facts: countUnscoped(kbFacts),
        classifications: countUnscoped(kbClasses),
        images: countUnscoped(kbImages),
        kbPuzzles: countUnscoped(kbPuzzles),
        activePuzzles: countUnscoped(puzzleList)
      },
      manifestPurpose: 'Compact taxonomy and semantic-dedupe reference only (zero base64, zero audio). Not a medical source and not a replacement for the canonical Knowledge Base.'
    };
  }

  function downloadSubjectSchemaManifest(subject, opts) {
    const manifest = buildSubjectSchemaManifest(subject, opts);
    const filename = `INICET_${sanitizeFilename(manifest.subject)}_Schema_Manifest.json`;
    const json = JSON.stringify(manifest, null, 2);
    const bytes = typeof TextEncoder !== 'undefined' ? new TextEncoder().encode(json).length : json.length;

    const doc = root.document;
    const UrlApi = root.URL || (typeof URL !== 'undefined' ? URL : null);
    const BlobApi = root.Blob || (typeof Blob !== 'undefined' ? Blob : null);

    if (doc && typeof doc.createElement === 'function' && UrlApi?.createObjectURL && BlobApi) {
      const blob = new BlobApi([json], { type: 'application/json;charset=utf-8' });
      const url = UrlApi.createObjectURL(blob);
      const a = doc.createElement('a');
      a.href = url;
      a.download = filename;
      if (doc.body && typeof doc.body.appendChild === 'function') {
        doc.body.appendChild(a);
        a.click();
        doc.body.removeChild(a);
      } else {
        a.click();
      }
      if (typeof setTimeout === 'function' && UrlApi.revokeObjectURL) {
        setTimeout(() => UrlApi.revokeObjectURL(url), 1500);
      }
      return { ok: true, downloaded: true, filename, bytes, manifest };
    }
    return { ok: true, downloaded: false, filename, bytes, json, manifest };
  }

  // Strictly aligned 1-to-1 with PROMPT_STRUCTURED_TEXT
  function parseStructuredTextToPuzzleV2(rawText, opts) {
    const options = opts && typeof opts === 'object' ? opts : {};
    const defaultPriority = ['A', 'B', 'C'].includes(cleanText(options.defaultPriority).toUpperCase())
      ? cleanText(options.defaultPriority).toUpperCase()
      : 'B';
    const text = String(rawText ?? '');
    const lines = text.split(/\r?\n/);

    const pieces = [];
    const skippedLines = [];
    const checkFlags = [];
    let inCodeFence = false;
    let seq = 0;

    for (let i = 0; i < lines.length; i++) {
      const rawLine = lines[i];
      const trimmed = rawLine.trim();
      if (!trimmed) continue;

      // Skip markdown fenced blocks (e.g., mermaid, json, code)
      if (/^```/.test(trimmed)) {
        inCodeFence = !inCodeFence;
        skippedLines.push({ lineNumber: i + 1, reason: 'CODE_FENCE', text: trimmed });
        continue;
      }
      if (inCodeFence) {
        skippedLines.push({ lineNumber: i + 1, reason: 'INSIDE_CODE_FENCE', text: trimmed });
        continue;
      }

      // Strictly accept ONLY hyphen/bullet-prefixed FACT / TRAP / BRIDGE / CLASS lines
      const m = trimmed.match(/^[-•*]\s*(FACT|TRAP|BRIDGE|CLASS)\s*:\s*(.+)$/i);
      if (!m) {
        const reason = /^\|/.test(trimmed)
          ? 'MARKDOWN_TABLE'
          : /^#{1,6}\s/.test(trimmed)
            ? 'HEADING'
            : /^(?:Q\d*[:.)]|\d+[.)]|[A-D][.)]|Answer(?:\s*Key)?\s*:)/i.test(trimmed)
              ? 'MCQ_OR_ANSWER_KEY'
              : 'NON_PREFIXED_LINE';
        skippedLines.push({ lineNumber: i + 1, reason, text: trimmed });
        continue;
      }

      const kind = m[1].toUpperCase();
      const body = m[2].trim();
      const parts = body.split('|').map((s) => s.trim());
      const statementRaw = parts[0] || '';
      if (!statementRaw) {
        skippedLines.push({ lineNumber: i + 1, reason: 'EMPTY_STATEMENT', text: trimmed });
        continue;
      }

      const kv = {};
      for (let p = 1; p < parts.length; p++) {
        const seg = parts[p];
        const colon = seg.indexOf(':');
        if (colon > 0) {
          const k = seg.slice(0, colon).trim().toUpperCase();
          const v = seg.slice(colon + 1).trim();
          if (k) kv[k] = v;
        }
      }

      const hasCheck = /\[CHECK\]/i.test(trimmed);
      const hasAdded = /\[ADDED\]/i.test(trimmed);
      const srcMatch = statementRaw.match(/\[SRC\s*:\s*([^\]]+)\]/i);
      const extractedSrc = srcMatch ? cleanText(srcMatch[1]) : '';
      const cleanFlagged = (s) => cleanText(
        String(s || '')
          .replace(/\[SRC\s*:\s*[^\]]*\]/gi, '')
          .replace(/\[(?:CHECK|ADDED)\]/gi, '')
          .replace(/\s{2,}/g, ' ')
      );

      const rawStatement = cleanFlagged(statementRaw);
      const cueRaw = cleanFlagged(kv.CUE || '');
      const hintRaw = cleanFlagged(kv.HINT || '');
      const patchRaw = cleanFlagged(kv.PATCH || '');
      const priRaw = cleanText(kv.PRI || kv.PRIORITY || '').toUpperCase();
      const priority = ['A', 'B', 'C'].includes(priRaw) ? priRaw : defaultPriority;

      let fact = rawStatement;
      let branches;
      let origin = 'pdf';
      if (kind === 'TRAP') {
        origin = 'trap';
        // ALWAYS preserve full TRAP statement in fact — NEVER overwrite with patchScript
        fact = rawStatement;
      } else if (kind === 'BRIDGE') {
        origin = 'bridge';
        fact = rawStatement;
      } else if (kind === 'CLASS') {
        origin = 'bridge';
        const colonIdx = rawStatement.indexOf(':');
        if (colonIdx > 0) {
          const className = cleanText(rawStatement.slice(0, colonIdx));
          const rest = cleanText(rawStatement.slice(colonIdx + 1));
          const items = rest.split(/[;>→▸]+/).map(cleanText).filter(Boolean);
          branches = [className, ...items].filter(Boolean);
          fact = items.length ? `${className}: ${items.join('; ')}` : rawStatement;
        } else {
          const items = rawStatement.split(/[;>→▸]+/).map(cleanText).filter(Boolean);
          if (items.length > 1) branches = items;
          fact = rawStatement;
        }
      } else {
        origin = 'pdf';
        fact = rawStatement;
      }

      const fallbackCue = fact.split(/\s+/).slice(0, 5).join(' ');
      const cue = cueRaw || fallbackCue;
      const hintQ = hintRaw || (kind === 'TRAP'
        ? `What is the 50/50 trap regarding: ${cue}?`
        : kind === 'CLASS'
          ? `List the subtypes/branches of ${branches?.[0] || cue}.`
          : `Recall: ${cue}`);
      const patchScript = patchRaw || fact;

      seq++;
      const piece = {
        id: `pc_v2_${Date.now()}_${seq}`,
        kind,
        fact,
        sourceText: extractedSrc || rawStatement,
        origin,
        cue,
        hintQ,
        patchScript,
        priority,
        needsCheck: hasCheck,
        addedExplanation: hasAdded,
        patchRecorded: false
      };
      if (extractedSrc) piece.originalSourceText = extractedSrc;
      if (branches && branches.length) piece.branches = branches;

      pieces.push(piece);
      if (hasCheck) {
        checkFlags.push({ lineNumber: i + 1, id: piece.id, kind, fact, rawLine: trimmed });
      }
    }

    return { pieces, skippedLines, checkFlags };
  }

  function getPrompt(which) {
    const k = normKey(which);
    if (k === 'p1' || k === 'prompt1' || k === '1') return PROMPT_1_TEXT;
    if (k === 'p2' || k === 'prompt2' || k === '2') return PROMPT_2_TEXT;
    if (k === 'verdict' || k === 'semantic' || k === 'borderline') return PROMPT_SEMANTIC_VERDICT_TEXT;
    if (k === 'structured' || k === 'addon' || k === 'text') return PROMPT_STRUCTURED_TEXT;
    return '';
  }

  async function copyPrompt(which) {
    const text = getPrompt(which);
    if (!text) return { ok: false, reason: 'UNKNOWN_PROMPT_KEY' };
    try {
      if (root.navigator?.clipboard?.writeText) {
        await root.navigator.clipboard.writeText(text);
        return { ok: true, method: 'clipboard', length: text.length };
      }
    } catch (_) {}
    return { ok: false, method: 'manual', text, length: text.length };
  }

  function auditPromptAlignment(kind, text) {
    const s = String(text || '');
    let checks;
    if (kind === 'structured') {
      checks = [
        ['US Spelling', /Orthopedics|Pediatrics/i.test(s)],
        ['Exam Archetypes', /ARCH:/.test(s)],
        ['Buzzwords', /BUZZ:/.test(s)],
        ['Trap + VS', /TRAP:/.test(s) && /VS:/.test(s)],
        ['Zero-PDF Rule', /SELF-CONTAINED ZERO-PDF RULE/.test(s)],
        ['Pre-Emit Self-Audit', /PRE-EMIT SELF-AUDIT/.test(s)]
      ];
    } else if (kind === 'verdict') {
      checks = [
        ['V2.1 Verdict Scope', /SEMANTIC DUPLICATE/.test(s) && /V2\.1/.test(s)],
        ['4-Way Verdicts', /SAME_FACT/.test(s) && /NEW_NUANCE/.test(s) && /GENUINE_CONTRADICTION/.test(s) && /REJECT_NOISE/.test(s)],
        ['US Spelling', /Orthopedics/.test(s) && /Pediatrics/.test(s)],
        ['Provenance Lock', /originalSourceText/.test(s)],
        ['Relationship Remap', /relationships\[\]/.test(s) && /canonicalId/.test(s)],
        ['Pre-Emit Self-Audit', /PRE-EMIT SELF-AUDIT/.test(s)]
      ];
    } else if (kind === 'p1_text' || kind === 'p2_text') {
      checks = [
        ['V2.1 Zero-Conflict', /V2\.1/.test(s) && /"conflicts": \[\]/.test(s)],
        ['Hold JSON for Part B', /HOLD JSON EMISSION/.test(s) && /ONE single combined UTF-8 JSON/i.test(s)],
        ['Stage 1 Gate', /STAGE 1 GATE|Stage 1 Gate/.test(s)],
        ['US Spelling', /Orthopedics/.test(s) && /Pediatrics/.test(s)],
        ['MutantSpec Lock', /mutantSpec/.test(s) && /It is false that:/.test(s)],
        ['Exam Archetypes', /examArchetype/.test(s)],
        ['Buzzwords', /"buzzwords"/.test(s)],
        ['Zero-PDF Rule', /SELF-CONTAINED ZERO-PDF RULE/.test(s)],
        ['Within-PDF Dedupe', /WITHIN-PDF SEMANTIC DEDUPE LOCK/.test(s)]
      ];
      if (kind === 'p2_text') {
        checks.push(['Manifest Lock', /MANIFEST LOCK/.test(s)]);
        checks.push(['4-Way Routing', /4-WAY ROUTING/.test(s) && /knownFactSummaries/.test(s)]);
      }
    } else if (kind === 'p1_image' || kind === 'p2_image') {
      checks = [
        ['V20.7 Contract', /20\.7\.0/.test(s)],
        ['Single Combined JSON', /ONE SINGLE COMBINED UTF-8 JSON/i.test(s)],
        ['5-Check Handshake', /5-CHECK ADAPTIVE VISUAL HANDSHAKE/.test(s)],
        ['Spatial + Table Anchor', /spatialAnchor/.test(s) && /table row header/i.test(s)],
        ['Q4 Drawing Blueprint', /textQ4DrawBlueprint/.test(s) && /imageQ4DrawBlueprint/.test(s)],
        ['Multi-Modality + Adaptive', /MULTI-MODALITY/.test(s) && /ADAPTIVE WEIGHTING/.test(s)],
        ['Center-Image Rule', /CENTER-IMAGE ANCHOR RULE/.test(s)],
        ['75-85% Text-Only', /needsImage/.test(s) && /75-85%/.test(s)],
        ['14.5 MB PDF Rule', /14\.5 MB/.test(s)],
        ['Validator Locks + Parity', /FIRST-TRY VALIDATOR LOCKS/.test(s) && /ALL 10 arrays/.test(s) && /ZERO-SKIP IMAGE PARITY LOCK/.test(s)],
        ['Pre-Emit Self-Audit', /PRE-EMIT SELF-AUDIT/.test(s)]
      ];
    } else {
      checks = [
        ['V2.1 + V20.7', /V2\.1/.test(s) && /20\.7\.0/.test(s)],
        ['Validator Locks', /FIRST-TRY VALIDATOR LOCKS/.test(s)],
        ['Pre-Emit Self-Audit', /PRE-EMIT SELF-AUDIT/.test(s)],
        ['10-Array IDs', /ALL 10 arrays/.test(s)],
        ['Image Parity Lock', /ZERO-SKIP IMAGE PARITY LOCK/.test(s)],
        ['5-Check Handshake', /5-CHECK ADAPTIVE VISUAL HANDSHAKE/.test(s) && /spatialAnchor/.test(s)],
        ['Q4 Drawing Blueprint', /textQ4DrawBlueprint/.test(s) && /imageQ4DrawBlueprint/.test(s)],
        ['Center-Image Rule', /CENTER-IMAGE ANCHOR RULE/.test(s)],
        ['75-85% Text-Only', /needsImage/.test(s) && /75-85%/.test(s)],
        ['14.5 MB PDF Rule', /14\.5 MB/.test(s)],
        ['Buzzwords', /"buzzwords"/.test(s)],
        ['Zero-PDF Rule', /SELF-CONTAINED ZERO-PDF RULE/.test(s)]
      ];
    }
    const failed = checks.filter(([, ok]) => !ok).map(([name]) => name);
    return { ok: failed.length === 0, passed: checks.length - failed.length, total: checks.length, failed };
  }

  root.INICET_PROMPTS_MANIFEST = Object.freeze({
    version: VERSION,
    MANIFEST_SCHEMA,
    DEDUPE_PROTOCOL_TEXT,
    IMAGE_CONTRACT_V207_TEXT,
    PROMPT_1_TEXT,
    PROMPT_2_TEXT,
    PROMPT_SEMANTIC_VERDICT_TEXT,
    PROMPT_STRUCTURED_TEXT,
    DEFAULT_RELATIONSHIP_TYPES: Object.freeze(DEFAULT_RELATIONSHIP_TYPES.slice()),
    buildSubjectSchemaManifest,
    downloadSubjectSchemaManifest,
    parseStructuredTextToPuzzleV2,
    auditPromptAlignment,
    getPrompt,
    copyPrompt
  });
})(typeof window !== 'undefined' ? window : globalThis);
