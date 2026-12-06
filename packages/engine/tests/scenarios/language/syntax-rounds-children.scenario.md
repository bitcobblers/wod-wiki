---
title: "Rounds marker with indented children"
capability: language
match: closed
---

Validates bare parenthesized rounds marker `(3)` with indented child efforts.

## Script

```wod
(3)
  10 Push Ups
  15 Air Squats
```

## Expect Parse

### Line 1
- Rounds 3 @parser

### Line 2
- Rep 10 @parser
- Effort "Push Ups" @parser

### Line 3
- Rep 15 @parser
- Effort "Air Squats" @parser
