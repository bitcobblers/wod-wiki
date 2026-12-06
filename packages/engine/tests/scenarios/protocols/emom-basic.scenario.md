---
title: "Basic EMOM — 3 Rounds"
capability: protocols
dialect: time
---

Validates timer-driven EMOM progression across 3 one-minute intervals, clean session completion, and WQL rep aggregation.

## Script

```wod
(3) :60 EMOM
  5 Pullups
```

## Timeline

### 0. start — Session initializes in waiting state
- depth: 2
- stack: SessionRoot > WaitingToStart
- status: idle

### 1. next — User starts EMOM, Round 1 mounted
- depth: 3
- round: EMOM 1/3
- status: running

### 2. tick 1:00 — Round 1 expires, Round 2 begins
- round: EMOM 2/3
- clock: 1:00

### 3. tick 1:00 — Round 2 expires, Round 3 begins
- round: EMOM 3/3
- clock: 2:00

### 4. tick 1:00 — Round 3 expires, session completes
- depth: 0
- status: completed
- clock: 3:00

## Assertions

- invariants
- analytics[metric="rep"] == 15 reps

## Queries

- `sum:rep{}` => value: 15
- `:session{}` => rows: 1
