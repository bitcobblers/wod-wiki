---
title: "Collectible timer with athlete-fillable rep"
capability: language
match: closed
---

Validates `?` athlete-fillable rep placeholder parsing alongside duration and resistance.

## Script

```wod
10:00 ? KB Snatch 16kg
```

## Expect Parse

### Line 1
- Duration 10:00 @parser
- Rep ? @hinted
- Effort "KB Snatch" @parser
- Resistance 16 kg @parser
