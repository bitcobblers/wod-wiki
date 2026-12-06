---
title: "Notebook Promotion & Feed Publication — End-to-End Subscriber Replication"
capability: lifecycle
dialect: time
tags: strength
---

Executes a user Journal workout, promotes the Note and opted-in Session into a public Notebook, publishes to an in-memory Feed tree, and verifies a fresh subscriber imports the Note, Session, and EventRecords intact.

## Script

```wod
(2) :30 EMOM
  6 Push-ups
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
- analytics[metric="rep"] == 12 reps

## Lifecycle

- source: user
- promote: notebook/coach-shared
- publish: true
- assert: promoted.notebooks >= 1
- assert: published.notes >= 1
- assert: published.sessions == 1
- assert: subscriber.notes >= 1
- assert: subscriber.sessions == 1
- assert: subscriber.events >= 2

## Queries

- `sum:rep{}` => value: 12
- `:session{}` => rows: 1
