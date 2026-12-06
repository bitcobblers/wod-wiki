---
title: "Property Note Precedence & Multi-Wave Metric Shake-Out"
capability: analytics
dialect: log
tags: kettlebell, heavy
---

Proves Property Note layer precedence (`statement > tag > effort > equipment > note > category`) inside the live runtime `Metric Shake-Out Queue`: `tag` resistance (`32 kg`) overrides `equipment` (`24 kg`), `note` (`20 kg`), and `category` (`16 kg`) for an unweighted statement, while an explicitly weighted statement (`50 kg`) overrides every Property Note layer.

## Properties

### category: equipment
- metrics.resistance: 16 kg
- metrics.met: 4

### note: note-frontmatter
- metrics.resistance: 20 kg
- metrics.work: reps * resistance
- metrics.power: work / convert(elapsed, s)

### equipment: kettlebell
- metrics.resistance: 24 kg

### effort: swing
- metrics.met: 8

### tag: heavy
- metrics.resistance: 32 kg

## Script

```log
10 Kettlebell Swing
5 Kettlebell Swing 50kg
```

## Timeline

### 0. start — Waiting to start
- depth: 2
- status: idle

### 1. next — Mount unweighted Kettlebell Swing (inherits tag resistance 32 kg)
- status: running

### 2. tick 4s — 4s elapsed on first set
- clock: 4s

### 3. next — Pop first set (work=320, power=80), mount explicitly weighted 50 kg set
- status: running
- assert: segments[effort="Kettlebell Swing" index=0].resistance == 32 kg
- assert: segments[effort="Kettlebell Swing" index=0].work == 320
- assert: segments[effort="Kettlebell Swing" index=0].power == 80

### 4. tick 5s — 5s elapsed on second set
- clock: 9s

### 5. next — Pop second set (statement 50 kg outranks tag 32 kg -> work=250, power=50)
- depth: 0
- status: completed

## Assertions

- invariants
- segments[effort="Kettlebell Swing" index=0].resistance == 32 kg
- segments[effort="Kettlebell Swing" index=0].work == 320
- segments[effort="Kettlebell Swing" index=0].power == 80
- segments[effort="Kettlebell Swing" index=1].resistance == 50 kg
- segments[effort="Kettlebell Swing" index=1].work == 250
- segments[effort="Kettlebell Swing" index=1].power == 50
- analytics[metric="rep"] == 15 reps
- diagnostics.count == 0

## Queries

- `sum:rep{}` => value: 15
- `:session{}` => rows: 1
