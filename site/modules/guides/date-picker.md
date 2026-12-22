## Ask a player for a date

```cs
using Carbon.Base;
using Carbon.Modules;

[ChatCommand("date")]
private void DateCommand(BasePlayer player)
{
    var picker = BaseModule.GetModule<DatePickerModule>();
    picker.Open(player, date =>
    {
        player.ChatMessage($"You picked {date:yyyy-MM-dd}");
    });
}
```

The picker closes itself after a choice.
