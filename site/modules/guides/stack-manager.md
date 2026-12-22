## Raise all stack sizes

Set `GlobalMultiplier`. With `2`, every stack is twice as big. To change one kind of item only, use `Categories`. Both count: a category at `3` and a global `2` give six times the normal stack.

## Set one item

`Items` takes the stack size you want, not a multiplier. This lets wood stack to 5000:

```json
"Items": {
  "wood": 5000
}
```

The category and `GlobalMultiplier` don't count for items on this list. Only `GlobalItemsMultiplier` does. Short names are on [Rustlas](https://rustlas.com/public/items).
