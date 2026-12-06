---
title: "AMRAP — Mid-Workout Abort, Analytics Finalization & WQL Query"
capability: protocols
dialect: time
sport: crossfit
match: subset
---

Athlete completes 1 full round and starts round 2 of a 5:00 AMRAP, then aborts mid-workout. Verifies Whiteboard DSL parsing, `user-abort` completion reason, finalized analytics summaries, trace invariants, and live WQL queries.

## Script

```wod
5:00 AMRAP
  10 Air Squats
  5 Push-ups
```

## Expect Parse

### Line 1
- Duration 5:00 @parser
- Effort "AMRAP" @parser

## Timeline

### 0. start — Waiting to start
- depth: 2
- status: idle

### 1. next — Begin AMRAP Round 1: Air Squats
- status: running
- round: AMRAP 1

### 2. tick 20s — Complete 10 Air Squats
- clock: 20s

### 3. next — Advance to Push-ups
- status: running
- assert: segments[effort="Air Squats" round=1].rep == 10

### 4. tick 15s — Complete 5 Push-ups
- clock: 35s

### 5. next — Loop to Round 2: Air Squats
- round: AMRAP 2
- assert: segments[effort="Push-ups" round=1].rep == 5

### 6. tick 10s — Mid-round 2 before abort
- clock: 45s

### 7. abort — Athlete aborts session early
- depth: 0
- status: completed
- popReason: user-abort

### 8. finalize — Explicitly materialize final analytics
- depth: 0
- status: completed

## Assertions

- invariants
- segments[completionReason="user-abort"].count >= 1
- segments[effort="Air Squats" round=1].rep@parser == 10
- segments[effort="Push-ups" round=1].rep@parser == 5
- segments[effort="Air Squats" round=1].elapsed == 20s
- segments[effort="Push-ups" round=1].elapsed == 15s
- analytics[metric="rep"] == 25 reps

## Queries

- `sum:rep{}` => value: 25
- `:session{}` => rows: 1
