---
title: "Log Block — Property Note Shake-Out (work/power/e1rm), Missing-Dep Diagnostic & WQL"
capability: analytics
dialect: log
tags: strength
---

Proves Property Note metric equations (`work = reps * resistance`, `power = work / convert(elapsed, s)`), skipped-dependency diagnostics on bodyweight Pushups, and WQL aggregation over the persisted session.

## Properties

### note: note-frontmatter
- metrics.work: reps * resistance
- metrics.power: work / convert(elapsed, s)

## Script

```log
5 Back Squat 100kg
10 Pushups
```

## Timeline

### 0. start — Waiting to start
- depth: 2
- status: idle

### 1. next — Mount Back Squat
- status: running

### 2. tick 1s — 1s elapsed on Back Squat
- clock: 1s

### 3. next — Pop Back Squat (resolves work=500, power=500, e1rm), mount Pushups
- status: running
- assert: segments[effort="Back Squat"].work == 500
- assert: segments[effort="Back Squat"].power == 500
- assert: segments[effort="Back Squat"].calc.e1rm@calculated ~= 116.7

### 4. tick 10s — 10s elapsed on Pushups
- clock: 11s

### 5. next — Pop Pushups (skips work -> Diagnostic missing resistance), finish session
- depth: 0
- status: completed
- assert: segments[effort="Pushups"].work absent
- assert: segments[effort="Pushups"].diagnostic missing=resistance

## Assertions

- invariants
- segments[effort="Back Squat"].work == 500
- segments[effort="Back Squat"].power == 500
- segments[effort="Back Squat"].resistance == 100 kg
- segments[effort="Back Squat"].calc.e1rm@calculated ~= 116.7
- segments[effort="Pushups"].work absent
- segments[effort="Pushups"].diagnostic missing=resistance
- analytics[metric="rep"] == 15 reps

## Queries

- `sum:rep{}` => value: 15
- `:session{}` => rows: 1
