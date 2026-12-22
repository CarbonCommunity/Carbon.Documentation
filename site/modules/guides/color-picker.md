## Let a player pick a color

```cs
using Carbon.Base;
using Carbon.Modules;

[ChatCommand("color")]
private void ColorCommand(BasePlayer player)
{
    var picker = BaseModule.GetModule<ColorPickerModule>();
    picker.Open(player, (hex, rgb, alpha) =>
    {
        player.ChatMessage($"You picked #{hex.TrimStart('#')}");
    });
}
```

`hex` sometimes starts with `#` and sometimes doesn't, so trim it as shown. `rgb` is the color the way Rust's UI wants it, like `0.5 0.2 0.1`. The picker closes itself.
