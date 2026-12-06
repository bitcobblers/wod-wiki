---
title: "Feed Workout Intake — Archival Pinning, Provenance & WQL Session Readback"
capability: lifecycle
dialect: time
sport: crossfit
---

Runs a read-only Feed Note through production `prepareJournalSessionRun`: verifies in-place archival pinning (`retention: session-pinned`, zero duplicate Notes), upstream provenance resolution, journal page attachment, and WQL `:session{}` readback.

## Script

```wod
(2) :30 EMOM
  5 Pullups
```

## Timeline

### 0. start — Waiting to start
- depth: 2
- status: idle

### 1. next — Round 1 begins
- round: EMOM 1/2
- status: running

### 2. tick 30s — Round 2 begins
- round: EMOM 2/2
- clock: 30s

### 3. tick 30s — Session completes
- depth: 0
- status: completed
- clock: 1:00

## Assertions

- invariants
- analytics[metric="rep"] == 10 reps

## Lifecycle

- source: feed (sport-crossfit)
- sourceNotebook: crossfit-heroes
- journalDate: 2026-11-10
- assert: pinned == true
- assert: clonedFromReadOnly == false
- assert: retention == session-pinned
- assert: upstreamStatus == live
- assert: notes.count == 1
- assert: sessions.count == 1
- assert: events.count >= 2
- assert: provenance.feedSourceId == sport-crossfit
- assert: provenance.sourceNotebookId == notebook/crossfit-heroes
- assert: page.date == 2026-11-10

## Queries

- `sum:rep{}` => value: 10
- `:session{}` => rows: 1
