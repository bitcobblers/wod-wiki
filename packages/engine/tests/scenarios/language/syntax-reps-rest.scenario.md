---
title: "Reps with a starred rest timer"
capability: language
match: closed
---

Validates starred required rest timer syntax (`*:30 Rest`) emitting `behavior.required_timer`.

## Script

```wod
10 Burpees
*:30 Rest
10 Burpees
```

## Expect Parse

### Line 1
- Rep 10 @parser
- Effort "Burpees" @parser

### Line 2
- Duration 0:30 @parser
- Hint behavior.required_timer @parser
- Effort "Rest" @parser

### Line 3
- Rep 10 @parser
- Effort "Burpees" @parser
