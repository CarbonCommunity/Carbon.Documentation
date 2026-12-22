## Ask for several values at once

```cs
using Carbon.Base;
using Carbon.Modules;
using System.Collections.Generic;

[ChatCommand("newkit")]
private void NewKitCommand(BasePlayer player)
{
    var fields = new Dictionary<string, ModalModule.Modal.Field>
    {
        ["name"] = ModalModule.Modal.Field.Make("Name", ModalModule.Modal.Field.FieldTypes.String, required: true),
        ["uses"] = ModalModule.Modal.Field.Make("Uses", ModalModule.Modal.Field.FieldTypes.Integer, @default: 1),
        ["tier"] = ModalModule.Modal.EnumField.MakeEnum("Tier", ["Free", "Paid"], @default: 0),
    };

    BaseModule.GetModule<ModalModule>().Open(player, "New kit", fields, onConfirm: (user, modal) =>
    {
        user.ChatMessage($"{modal.Get<string>("name")}, {modal.Get<int>("uses")} uses");
    });
}
```

The player can't confirm until every required field has a value. An enum field gives you the position in the list, so `0` is `Free`.

A window shows four fields at a time and adds pages for the rest.

## Check a value yourself

`customIsInvalid` gets the field and returns the text to show, or `null` when the value is fine.
