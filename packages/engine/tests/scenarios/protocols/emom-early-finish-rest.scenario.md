---
title: "EMOM — Early Finish Injects Locked Rest Block"
capability: protocols
dialect: time
sport: crossfit
---

Athlete finishes EMOM work early with time remaining in the minute; runtime injects a required `Rest` block that ignores `next` until the interval expires.

## Script

```wod
(2) :60 EMOM
  5 Pullups
```

## Timeline

### 0. start — Waiting to start
- depth: 2
- status: idle

### 1. next — Round 1 begins
- depth: 3
- round: EMOM 1/2
- status: running

### 2. tick 20s — Athlete completes 5 Pullups in 20s
- clock: 20s

### 3. next — Early finish injects Rest block for remaining 40s
- top: Rest
- polarity: rest
- assert: segments[effort="Pullups" round=1].rep == 5

### 4. next — Next is ignored while required Rest is active
- top: Rest
- polarity: rest

### 5. tick 40s — Rest expires, Round 2 begins
- round: EMOM 2/2
- clock: 1:00
- polarity: work

### 6. tick 25s — Athlete finishes Round 2 Pullups
- clock: 1:25

### 7. next — Final round completes immediately (no trailing rest after last round)
- depth: 0
- status: completed
- clock: 1:25

## Assertions

- invariants
- segments[blockType="Rest"].count == 1
- segments[effort="Pullups"].count == 2
- segments[effort="Pullups"].sum(rep) == 10
- analytics[metric="rep"] == 10 reps

## Queries

- `sum:rep{}` => value: 10
- `:session{}` => rows: 1
