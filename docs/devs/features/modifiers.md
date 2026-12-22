---
title: Modifiers
description: Modifiers are JSON files that add new fields to Rust classes when the server boots, with optional saving to disk.
---

# Modifiers

Modifiers let your plugin add new fields to Rust's own classes, such as a `Tags` list on `BasePlayer`. You describe the fields in a JSON file, and Carbon adds them to the game assemblies when the server boots.

## Quick start

1. Create `carbon/modifiers/MyPlugin.json`. Name it after your plugin file.
2. Add the fields you want:

   ```json
   [
     {
       "Assembly": "Assembly-CSharp",
       "Name": "BasePlayer",
       "Fields": [
         { "Name": "Tags", "Type": "System.Collections.Generic.List`1[System.String]" },
         { "Name": "WarningCount", "Type": "System.Int32" },
         { "Name": "TotalWarnings", "Type": "System.Int32", "IsStatic": true }
       ]
     }
   ]
   ```

3. Restart the server. Modifiers only apply at boot.
4. Use the new fields in `plugins/MyPlugin.cs`:

   ```csharp
   namespace Carbon.Plugins;

   [Info("MyPlugin", "you", "1.0.0")]
   public class MyPlugin : CarbonPlugin
   {
       private void OnServerInitialized()
       {
   #if MODIFIERS_PATCHED
           foreach (var player in BasePlayer.activePlayerList)
           {
               player.Tags ??= new();
               player.WarningCount++;
               BasePlayer.TotalWarnings++;
           }
   #endif
       }
   }
   ```

::: tip
To see the new fields in your IDE, set up your project as described in [Creating your project](/devs/creating-your-project).
:::

## The MODIFIERS_PATCHED symbol

When a modifier file has the same name as your plugin file (`MyPlugin.json` and `MyPlugin.cs`), Carbon defines `MODIFIERS_PATCHED` when it compiles that plugin.

Wrap code that uses the new fields in `#if MODIFIERS_PATCHED`. Without it, the plugin fails to compile on servers where the modifier wasn't applied, for example before the first restart.

## File format

A modifier file is a JSON array. Each entry targets one class.

| Key | Required | What it does |
| --- | --- | --- |
| `Assembly` | Yes | Assembly file name without `.dll`, for example `Assembly-CSharp`. |
| `Name` | Yes | Full name of the class to change, for example `BasePlayer`. |
| `Fields` | No | List of fields to add. |

Each field has these keys:

| Key | Default | What it does |
| --- | --- | --- |
| `Name` | (required) | Field name. Must not match an existing field or property. |
| `Type` | (required) | Full .NET type name, like `System.Int32` or ``System.Collections.Generic.List`1[System.String]``. |
| `DefaultValue` | none | Stored as metadata only. It does not set the field's starting value. |
| `IsStatic` | `false` | Makes the field static. Not used for saved fields. |
| `ShouldSave` | `false` | Saves the field to disk with the entity. See below. |

Entries with a missing `Assembly`, `Name`, field `Name` or field `Type` are skipped. If a type or field can't be created, Carbon prints a message such as `Couldn't find field type for modifier` in the boot log.

::: tip
Don't rely on `DefaultValue` to initialize a field. Assign the value in code, like `player.Tags ??= new();` above.
:::

## Saved fields

Set `"ShouldSave": true` to keep a field's value across restarts. This only works on classes that derive from `BaseNetworkable` (all Rust entities do).

```json
[
  {
    "Assembly": "Assembly-CSharp",
    "Name": "BasePlayer",
    "Fields": [
      { "Name": "hasSeenWelcomeUi", "Type": "System.Boolean", "ShouldSave": true },
      { "Name": "timeSinceUiOpen", "Type": "System.Single", "ShouldSave": true }
    ]
  }
]
```

Saved fields are not added to the class directly. Carbon creates a data class named after the class plus `CarbonData`, and adds a field to hold it:

| Class | Data class | Field on the class |
| --- | --- | --- |
| `BasePlayer` | `BasePlayerCarbonData` | `basePlayerCarbonData` |
| `BuildingBlock` | `BuildingBlockCarbonData` | `buildingBlockCarbonData` |

Saved fields from every modifier file that targets the same class end up in the same data class.

Use it like this:

```csharp
private void OnPlayerConnected(BasePlayer player)
{
#if MODIFIERS_PATCHED
    // Once assigned, the data object is saved with the entity
    player.basePlayerCarbonData ??= new BasePlayerCarbonData();
    player.basePlayerCarbonData.hasSeenWelcomeUi = true;
    player.basePlayerCarbonData.timeSinceUiOpen = UnityEngine.Time.realtimeSinceStartup;
#endif
}
```

Set the field back to `null` to remove that entity's data from the save.

### How saving works

- Data is saved right before Rust's own save, and loaded right after entities spawn from the save.
- It is stored next to the map save as `<save name>.carbon.sav` in `server/<identity>/`.
- Data only lives as long as the entity. When the entity is killed, its data is dropped on the next save.

You'll see these lines in the console when there is data to load or save:

```txt
Spawning 9932 entities from save
Processed 482 entities with Carbon modifier data
```

```txt
Saved 2,426 ents with Carbon modifier data
Saved 10,077 ents, cache(0.09), write(0.00), disk(0.00).
```

::: details What Carbon generates
For the `BasePlayer` example above, Carbon generates roughly this:

```csharp
[ProtoContract(ImplicitFields = ImplicitFields.AllPublic)]
public class BasePlayerCarbonData : StoredModifiers.Data
{
    public bool hasSeenWelcomeUi;
    public float timeSinceUiOpen;
}

// Added to BasePlayer:
[NonSerialized]
public BasePlayerCarbonData basePlayerCarbonData;

public override void Load(BaseNetworkable.LoadInfo info)
{
    base.Load(info);
    StoredModifiers.TryGetData<BasePlayerCarbonData>(this, ref basePlayerCarbonData, info);
    // ...
}

public override void Save(BaseNetworkable.SaveInfo info)
{
    base.Save(info);
    StoredModifiers.TryUpdateData<BasePlayerCarbonData>(this, basePlayerCarbonData, info);
    // ...
}
```

The data class is also registered as a ProtoBuf subtype of `StoredModifiers.Data`, so it can be serialized.
:::

## Folder

Modifier files go in `carbon/modifiers`. Start the server with `-carbon.modifierdir <path>` to use a different folder. Every file in the folder is read, and changes need a server restart.

## Related

- [Creating your project](/devs/creating-your-project)
- [Conditionals](/devs/features/conditionals)
- [Switches](/references/switches/)
- [Source: Modifier.cs](https://github.com/CarbonCommunity/Carbon/blob/production/src/Carbon.Tools/Carbon.Publicizer.Shared/Modifier.cs)
- [Source: StoredModifiers.cs](https://github.com/CarbonCommunity/Carbon/blob/production/src/Carbon.Components/Carbon.Common/src/Carbon/Components/StoredModifiers.cs)
