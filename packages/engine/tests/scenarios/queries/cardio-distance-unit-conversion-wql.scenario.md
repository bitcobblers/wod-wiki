---
title: "Endurance Cardio — Distance Unit Conversion & Tag-Filtered WQL"
capability: queries
dialect: time
tags: cardio, running
vo2max: 52
---

Executes a two-interval cardio session (`800m Run`, `1200m Run`), persists into SqlStorage with athlete tags and `vo2max`, and validates WQL distance aggregation with unit conversion (`m` and `prefer: km`) plus `:session{}`.

## Script

```wod
:? 800m Run
:? 1200m Run
```

## Timeline

### 0. start — Waiting to start
- depth: 2
- status: idle

### 1. next — Start 800m Run
- status: running

### 2. tick 3:00 — Finish 800m Run
- clock: 3:00

### 3. next — Start 1200m Run
- status: running

### 4. tick 4:30 — Finish 1200m Run
- clock: 7:30

### 5. next — Complete session
- depth: 0
- status: completed

## Assertions

- invariants
- segments[effort="Run"].count == 2

## Queries

- `sum:distance{}` => value: 2000 unit: m
- `sum:distance{}` => value: 2 unit: km prefer: km
- `:session{}` => rows: 1
