---
title: "Plain timers with efforts"
capability: language
match: closed
---

Validates standalone countdown timers paired with cardio efforts and dialect hints.

## Script

```wod
5:00 Run
10:00 Row
```

## Expect Parse

### Line 1
- Duration 5:00 @parser
- Effort "Run" @parser
- Hint domain.cardio @dialect
- Hint workout.run @dialect
- Hint behavior.aerobic @dialect

### Line 2
- Duration 10:00 @parser
- Effort "Row" @parser
- Hint domain.cardio @dialect
- Hint workout.row @dialect
- Hint behavior.aerobic @dialect
