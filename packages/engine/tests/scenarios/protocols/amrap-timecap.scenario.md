---
title: "AMRAP — Multiple Rounds & Time Cap"
capability: protocols
dialect: time
---

Athlete completes multiple rounds of an AMRAP via Next taps until the 2:00 countdown expires and terminates the session.

## Script

```wod
2:00 AMRAP
  10 Air Squats
  5 Push-ups
```

## Timeline

### 0. start — Waiting to start
- depth: 2

### 1. next — Start AMRAP, first movement mounted
- status: running

### 2. tick 20s — Athlete finishes Air Squats
- clock: 20s

### 3. next — Advance to Push-ups
- status: running

### 4. tick 20s — Athlete finishes Push-ups
- clock: 40s

### 5. next — Loops back into Round 2
- status: running

### 6. tick 1:20 — Time cap reached at 2:00, session completes
- depth: 0
- status: completed
- clock: 2:00

## Assertions

- invariants

## Queries

- `sum:rep{}` => value: 25
- `:session{}` => rows: 1
