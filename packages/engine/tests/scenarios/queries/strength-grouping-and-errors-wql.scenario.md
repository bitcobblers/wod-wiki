---
title: "Strength Logging — WQL Rep Grouping, Total Volume & Retired Syntax Error"
capability: queries
dialect: log
tags: strength, barbell
---

Executes a multi-movement strength workout, persists its Session and EventRecords into in-memory SqlStorage, and verifies WQL scalar aggregates, grouped breakdowns by effort, `:session{}` find rows, and retired `rows:` error handling.

## Script

```log
5 Back Squat 100kg
8 Romanian Deadlift 80kg
```

## Timeline

### 0. start — Waiting to start
- depth: 2
- status: idle

### 1. next — Mount Back Squat
- status: running

### 2. tick 20s — Finish Back Squat
- clock: 20s

### 3. next — Mount Romanian Deadlift
- status: running

### 4. tick 25s — Finish Romanian Deadlift
- clock: 45s

### 5. next — Complete workout
- depth: 0
- status: completed

## Assertions

- invariants
- analytics[metric="rep"] == 13 reps

## Queries

- `sum:rep{}` => value: 13
- `sum:rep{} by {effort}` => groups: back-squat=5, romanian-deadlift=8
- `:session{}` => rows: 1
- `rows:` => error: "retired"
