---
title: "For Time — 21-15-9 Fran Progression"
capability: protocols
dialect: time
---

Validates descending rep-scheme rounds (21-15-9) stepped through manually with Next events to completion and queried via WQL.

## Script

```wod
(21-15-9)
  Thrusters @95lb
  Pull-ups
```

## Timeline

### 0. start — Waiting to start
- depth: 2

### 1. next — Round 1 (21): Thrusters
- status: running

### 2. tick 30s — 21 Thrusters done
- clock: 30s

### 3. next — Round 1 (21): Pull-ups
- status: running

### 4. tick 25s — 21 Pull-ups done
- clock: 55s

### 5. next — Round 2 (15): Thrusters
- status: running

### 6. tick 25s — 15 Thrusters done
- clock: 1:20

### 7. next — Round 2 (15): Pull-ups
- status: running

### 8. tick 20s — 15 Pull-ups done
- clock: 1:40

### 9. next — Round 3 (9): Thrusters
- status: running

### 10. tick 15s — 9 Thrusters done
- clock: 1:55

### 11. next — Round 3 (9): Pull-ups
- status: running

### 12. tick 15s — 9 Pull-ups done
- clock: 2:10

### 13. next — Workout completes
- depth: 0
- status: completed

## Assertions

- invariants
- analytics[metric="rep"] == 90 reps

## Queries

- `sum:rep{}` => value: 90
- `:session{}` => rows: 1
