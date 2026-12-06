---
title: "EMOM — Overrun Auto-Pop"
capability: protocols
dialect: time
---

When the athlete does not tap Next before the interval expires, the authoritative EMOM timer force-pops the active exercise and advances to the next round.

## Script

```wod
(3) :30 EMOM
  10 Heavy Deadlifts
```

## Timeline

### 0. start — Waiting to start
- depth: 2

### 1. next — Round 1 begins
- round: EMOM 1/3

### 2. tick 30s — Overrun: timer force-pops R1 effort and starts R2
- round: EMOM 2/3
- popReason: forced-pop

### 3. tick 30s — Overrun: R2 force-popped, R3 starts
- round: EMOM 3/3
- popReason: forced-pop

### 4. tick 30s — Final interval expires, session ends cleanly
- depth: 0
- status: completed

## Assertions

- invariants

## Queries

- `sum:rep{}` => value: 30
- `:session{}` => rows: 1
