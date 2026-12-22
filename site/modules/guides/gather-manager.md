## Raise your gather rates

Each list takes the short name of an item and a multiplier. `*` covers everything you don't name. This gives twice of everything from trees, ore and animals, and three times the sulfur ore:

```json
"Gather": {
  "*": 2,
  "sulfur.ore": 3
}
```

| List | What it changes |
| --- | --- |
| `Gather` | Trees, ore, animals, grown plants and fish |
| `Pickup` | Things you pick up from the ground |
| `Quarry` | Quarries |
| `Excavator` | The giant excavator |

Short names are on [Rustlas](https://rustlas.com/public/items). Amounts are rounded up.

## Keep something at the normal rate

Name the item and set it to `1`. The seeds are already in `Pickup` for that reason. Don't delete them, because Carbon puts them back at `1`.
