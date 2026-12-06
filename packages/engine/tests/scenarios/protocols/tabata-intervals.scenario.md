---
title: "Tabata — 2 Rounds of 20s Work / 10s Rest"
capability: protocols
dialect: time
sport: crossfit
---

Exercises a 2-round Tabata interval structure with alternating work (`:20 Air Squats`) and rest (`:10 Rest`) timers, verifying polarity transitions, round tracking, trace invariants, and WQL session persistence.

## Script

```wod
(2) Tabata
  :20 Air Squats
  :10 Rest
```

## Timeline

### 0. start — Waiting to start
- depth: 2
- status: idle

### 1. next — Round 1 Work (:20 Air Squats)
- round: Rounds 1/2
- polarity: work
- status: running

### 2. tick 20s — Round 1 Work expires, Round 1 Rest (:10 Rest) begins
- clock: 20s
- polarity: rest

### 3. tick 10s — Round 1 Rest expires, Round 2 Work begins
- clock: 30s
- round: Rounds 2/2
- polarity: work

### 4. tick 20s — Round 2 Work expires, Round 2 Rest begins
- clock: 50s
- polarity: rest

### 5. tick 10s — Round 2 Rest expires, Tabata completes
- depth: 0
- status: completed
- clock: 1:00

## Assertions

- invariants
- segments[effort="Air Squats" round=1].elapsed == 20s
- segments[effort="Air Squats" round=2].elapsed == 20s
- segments[effort="Air Squats"].count == 2

## Queries

- `:session{}` => rows: 1
