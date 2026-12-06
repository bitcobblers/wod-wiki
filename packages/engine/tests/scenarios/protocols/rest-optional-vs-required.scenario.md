---
title: "Rest Timers — Optional (:30 Rest) vs Required (*:30 Rest)"
capability: protocols
dialect: time
---

Compares an optional authored rest (`:30 Rest`, skippable via `next`) against a required authored rest (`*:30 Rest`, locked against `next` until the countdown expires).

## Script

```wod
:30 Rest
*:30 Rest
```

## Timeline

### 0. start — Waiting to start
- depth: 2
- status: idle

### 1. next — Mount optional :30 Rest
- top: Timer
- polarity: rest
- status: running

### 2. tick 10s — Wait 10s into optional rest
- clock: 10s
- polarity: rest

### 3. next — Skip remaining optional rest, enter required *:30 Rest
- top: Timer
- polarity: rest
- assert: segments[blockType="Timer"].elapsed == 10s

### 4. tick 10s — 10s into required rest
- clock: 20s
- polarity: rest

### 5. next — Next is ignored while required rest is locked
- top: Timer
- polarity: rest

### 6. tick 20s — Required rest expires at 30s, session completes
- depth: 0
- status: completed
- clock: 40s

## Assertions

- invariants
- segments[blockType="Timer"].count == 2
- segments[blockType="Timer"].sum(elapsed) == 40s

## Queries

- `:session{}` => rows: 1
