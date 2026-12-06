---
title: "Trailing comments and custom metric objects"
capability: language
match: closed
---

Validates `//` trailing comment capture as `Text` metrics and inline JSON custom metric objects (`intensity`, `rpe`).

## Script

```wod
10 Back Squat 225lb // last set heavy
5 Back Squat 225lb {"intensity": 80, "rpe": 8}
```

## Expect Parse

### Line 1
- Rep 10 @parser
- Effort "Back Squat" @parser
- Resistance 225 lb @parser
- Text text:"last set heavy" @parser

### Line 2
- Rep 5 @parser
- Effort "Back Squat" @parser
- Resistance 225 lb @parser
- Intensity 80 @parser
- SessionRpe 8 @parser
