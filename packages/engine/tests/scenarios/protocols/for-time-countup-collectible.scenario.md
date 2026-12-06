---
title: "For Time — Count-Up (^5:00) & Collectible (:?) Timers"
capability: protocols
dialect: time
---

Exercises explicit count-up (`^5:00`) and collectible (`:?`) timers with pause/resume and manual completion, verifying `Spans`, `Elapsed`, `Total`, finalized analytics, and WQL queries.

## Script

```wod
^5:00 20 Burpees
:? 400m Run
```

## Timeline

### 0. start — Waiting to start
- depth: 2
- status: idle

### 1. next — Mount count-up timer for 20 Burpees
- top: Timer
- status: running

### 2. tick 30s — 30s active work on Burpees
- clock: 30s

### 3. pause — Pause timer for 10s
- status: paused

### 4. tick 10s — Paused interval (clock advances, active timer paused)
- clock: 40s
- status: paused

### 5. resume — Resume Burpees timer
- status: running

### 6. tick 20s — 20s more active work (50s active, 60s total bracket)
- clock: 1:00

### 7. next — Finish Burpees, advance to collectible Run timer
- top: Timer
- status: running
- assert: segments[effort="Burpees"].rep == 20
- assert: segments[effort="Burpees"].elapsed == 50s
- assert: segments[effort="Burpees"].total == 1:00
- assert: segments[effort="Burpees"].spans.count == 2

### 8. tick 1:30 — Complete 400m Run in 1:30
- clock: 2:30

### 9. next — Complete workout
- depth: 0
- status: completed

## Assertions

- invariants
- segments[effort="Burpees"].rep@parser == 20
- segments[effort="Burpees"].elapsed == 50s
- segments[effort="Burpees"].total == 1:00
- segments[effort="Run"].elapsed == 1:30
- analytics[metric="rep"] == 20 reps

## Queries

- `sum:rep{}` => value: 20
- `sum:distance{}` => value: 400 unit: m
- `:session{}` => rows: 1
