---
title: "Log Block — 5x5 Back Squat Strength Logging & Built-In Calcs"
capability: analytics
dialect: log
tags: strength, barbell
---

Executes a `log` dialect strength workout (`5x5 Back Squat @ 100 kg`), verifying per-set runtime metric records (`rep`, `resistance`, `calc.e1rm`, `calc.pct1rm`, `CurrentRound`), finalized analytics summaries, and WQL queries.

## Script

```log
5x5 Back Squat @ 100 kg
```

## Timeline

### 0. start — Waiting to start
- depth: 2
- status: idle

### 1. next — Set 1/5
- status: running
- round: Rounds 1/5

### 2. tick 15s — Complete Set 1
- clock: 15s

### 3. next — Set 2/5
- round: Rounds 2/5
- assert: segments[effort="Back Squat" round=1].rep == 5
- assert: segments[effort="Back Squat" round=1].resistance == 100 kg
- assert: segments[effort="Back Squat" round=1].calc.e1rm@calculated ~= 116.7

### 4. tick 15s — Complete Set 2
- clock: 30s

### 5. next — Set 3/5
- round: Rounds 3/5

### 6. tick 15s — Complete Set 3
- clock: 45s

### 7. next — Set 4/5
- round: Rounds 4/5

### 8. tick 15s — Complete Set 4
- clock: 1:00

### 9. next — Set 5/5
- round: Rounds 5/5

### 10. tick 15s — Complete Set 5
- clock: 1:15

### 11. next — Finish session
- depth: 0
- status: completed

## Assertions

- invariants
- segments[effort="Back Squat"].count == 5
- segments[effort="Back Squat"].sum(rep) == 25
- segments[effort="Back Squat" round=5].calc.e1rm@calculated ~= 116.7
- segments[effort="Back Squat" round=5].calc.pct1rm@calculated ~= 85.7
- analytics[metric="rep"] == 25 reps
- diagnostics.count == 0

## Queries

- `sum:rep{}` => value: 25
- `:session{}` => rows: 1
