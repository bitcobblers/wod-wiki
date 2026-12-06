---
title: "Raw grammar parse without dialect analyzers"
capability: language
match: closed
withoutDialects: true
---

Validates `withoutDialects: true` produces pure parser metrics with zero `@dialect` hints.

## Script

```wod
5:00 Run
AMRAP 20
```

## Expect Parse

### Line 1
- Duration 5:00 @parser
- Effort "Run" @parser

### Line 2
- Effort "AMRAP" @parser
- Rep 20 @parser
