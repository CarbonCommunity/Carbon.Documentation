import type { ApiType, MemberLink } from './types'

interface Usage {
  /** What to use it for, in the list of types to start with. */
  text: string
  code?: string
  guide?: MemberLink
  isStart?: boolean
}

/** Short examples for the types plugins use most, by full name. In the order of the "start with these" list. */
export const USAGE: Record<string, Usage> = {
  'Carbon.Plugins.CarbonPlugin': {
    text: 'Start a plugin with every Oxide library at hand.',
    code: `namespace Carbon.Plugins;

[Info("Hello", "You", "1.0.0")]
public class Hello : CarbonPlugin
{
    private void OnServerInitialized() => Puts("Ready");
}`,
    guide: { text: 'Write your first plugin', link: '/devs/first-plugin' },
    isStart: true,
  },
  'Carbon.Plugins.VanillaPlugin': {
    text: 'Start a plugin that runs in every edition, without Oxide.',
    code: `namespace Carbon.Plugins;

[Info("Hello", "You", "1.0.0")]
public class Hello : VanillaPlugin
{
    [ChatCommand("hello")]
    private void HelloCommand(BasePlayer player, string command, string[] args)
    {
        player.ChatMessage($"Hello, {player.displayName}!");
    }
}`,
    guide: { text: 'Carbon or Vanilla plugin?', link: '/devs/editions' },
    isStart: true,
  },
  ChatCommandAttribute: {
    text: 'Add a chat command.',
    code: `[ChatCommand("hello")]
private void HelloCommand(BasePlayer player, string command, string[] args)
{
    player.ChatMessage($"Hello, {player.displayName}!");
}`,
    guide: { text: 'Commands', link: '/devs/commands' },
    isStart: true,
  },
  'Oxide.Core.Libraries.Permission': {
    text: 'Register and check permissions.',
    code: `private const string Use = "myplugin.use";

private void Init() => permission.RegisterPermission(Use, this);

private bool CanUse(BasePlayer player) => permission.UserHasPermission(player.UserIDString, Use);`,
    guide: { text: 'Permissions', link: '/devs/permissions' },
    isStart: true,
  },
  'Oxide.Plugins.PluginTimers': {
    text: 'Run something later or again and again.',
    code: `timer.Once(5f, () => Puts("Five seconds later"));

timer.Every(300f, () => server.Broadcast("Read the rules."));`,
    guide: { text: 'Timers and frames', link: '/devs/timers' },
    isStart: true,
  },
  'Carbon.Components.LUI': {
    text: 'Draw an interface. The newer and faster of the two builders.',
    code: `using var cui = CreateCUI();
var root = cui.v2.CreateParent(CUI.ClientPanels.Overlay, LuiPosition.Full, "my.root").SetDestroy("my.root");
cui.v2.CreateText(root, LuiPosition.Full, LuiOffset.None, 18, LuiColors.White, "Hello", TextAnchor.MiddleCenter);
cui.v2.SendUi(player);`,
    guide: { text: 'Interfaces with LUI', link: '/devs/lui' },
    isStart: true,
  },
  'Carbon.Components.CUI': {
    text: 'Draw an interface with anchors and offsets as plain numbers.',
    code: `using var cui = CreateCUI();
var container = cui.CreateContainer("my.panel", "0.1 0.1 0.1 0.95",
    xMin: 0.35f, xMax: 0.65f, yMin: 0.4f, yMax: 0.6f, destroyUi: "my.panel");
cui.CreateText(container, "my.panel", "1 1 1 1", "Hello", 18);
cui.Send(container, player);`,
    guide: { text: 'Interfaces with CUI', link: '/devs/cui' },
    isStart: true,
  },
  'Oxide.Core.DataFileSystem': {
    text: 'Save your plugin’s data as JSON and read it back.',
    code: `using Oxide.Core;

var scores = Interface.Oxide.DataFileSystem.ReadObject<Dictionary<ulong, int>>("MyPlugin");
Interface.Oxide.DataFileSystem.WriteObject("MyPlugin", scores);`,
    guide: { text: 'Data files', link: '/devs/data' },
    isStart: true,
  },
  'Oxide.Core.Libraries.Lang': {
    text: 'Show messages in the player’s own language.',
    code: `protected override void LoadDefaultMessages()
{
    lang.RegisterMessages(new Dictionary<string, string> { ["Hello"] = "Hello, {0}!" }, this);
}

private string Hello(BasePlayer player) =>
    string.Format(lang.GetMessage("Hello", this, player.UserIDString), player.displayName);`,
    guide: { text: 'Translations', link: '/devs/localization' },
    isStart: true,
  },
  'Oxide.Core.Libraries.WebRequests': {
    text: 'Ask another website or service for something.',
    code: `webrequest.Enqueue("https://example.com/api", null, (code, body) =>
{
    if (code != 200 || body == null) return;
    Puts(body);
}, this);`,
    guide: { text: 'Web requests', link: '/devs/web-requests' },
    isStart: true,
  },
  'Carbon.Base.BaseModule': {
    text: 'Get one of Carbon’s modules, like the image database.',
    code: `using Carbon.Base;
using Carbon.Modules;

var images = BaseModule.GetModule<ImageDatabaseModule>();`,
    guide: { text: 'Use modules in a plugin', link: '/devs/using-modules' },
    isStart: true,
  },
  'Carbon.Community': {
    text: 'Reach Carbon itself: its config, plugins, modules and scheduler.',
    code: `Community.Runtime.Scheduler.NextFrame(() => Puts("Next frame"));`,
    guide: { text: 'Architecture', link: '/devs/internals/' },
    isStart: true,
  },
  'Carbon.Components.Scheduler': {
    text: 'Run something later in every edition.',
    code: `private Scheduler.Delay _tick;

private void OnServerInitialized() => _tick = Community.Runtime.Scheduler.Every(60f, () => Puts("A minute passed"));

private void Unload() => _tick?.Destroy();`,
    guide: { text: 'Timers and frames', link: '/devs/timers' },
  },
  ConsoleCommandAttribute: {
    text: 'Add a console command.',
    code: `[ConsoleCommand("myplugin.save"), AuthLevel(2)]
private void SaveCommand(ConsoleSystem.Arg arg)
{
    arg.ReplyWith("Saved.");
}`,
    guide: { text: 'Commands', link: '/devs/commands' },
  },
  ProtectedCommandAttribute: {
    text: 'Handle clicks from your own interface.',
    code: `[ProtectedCommand("myplugin.close")]
private void CloseCommand(ConsoleSystem.Arg arg)
{
    using var cui = CreateCUI();
    cui.Destroy("my.panel", arg.Player());
}`,
    guide: { text: 'Interfaces with CUI', link: '/devs/cui' },
  },
  'Carbon.Components.Vault': {
    text: 'Keep keys and passwords out of your configs.',
    code: `string key = Vault.Get(Vault.Global, "myapikey");`,
    guide: { text: 'Vault', link: '/devs/vault' },
  },
  'Carbon.Components.ClientEntity': {
    text: 'Show an entity to chosen players only.',
    code: `var chair = ClientEntity.Create("assets/prefabs/deployable/chair/chair.deployed.prefab",
    player.transform.position, Quaternion.identity);
chair?.SpawnFor(player.Connection);`,
    guide: { text: 'Client entities', link: '/devs/client-entities' },
  },
  'Carbon.Components.CustomVitalManager': {
    text: 'Add your own entries to a player’s vitals.',
    code: `var info = CustomVitalManager.RentVitalInfo(backgroundColor: new Color(0f, 0f, 0f, 0.9f), leftText: "Event soon", leftTextColor: Color.white);
var vital = CustomVitalManager.AddSharedVital(info);`,
    guide: { text: 'Custom vitals', link: '/devs/vitals' },
  },
}

const GUIDES: [pattern: RegExp, guide: MemberLink][] = [
  [/^Carbon\.Components\.(Lui|LUI)/, { text: 'Interfaces with LUI', link: '/devs/lui' }],
  [/^(Carbon\.Components|Oxide\.Game\.Rust\.Cui)\.(Cui|ICui|CUI)/, { text: 'Interfaces with CUI', link: '/devs/cui' }],
  [/^Carbon\.Components\.Bridge/, { text: 'Bridge', link: '/devs/bridge' }],
  [/^Carbon\.Components\.Vault/, { text: 'Vault', link: '/devs/vault' }],
  [/^Carbon\.Hooks\./, { text: 'Add a hook to Carbon', link: '/devs/internals/writing-hooks' }],
  [/AutoPatchAttribute/, { text: 'Harmony patches', link: '/devs/harmony' }],
  [/^Carbon\.Base\.CarbonModule|IModulePackage$/, { text: 'Write a module', link: '/devs/writing-modules' }],
  [/^Carbon\.HookCaller|HookMethodAttribute$/, { text: 'Talk to other plugins', link: '/devs/plugin-calls' }],
]

export function usageOf(type: ApiType): Omit<Usage, 'text' | 'isStart'> | undefined {
  const name = type.namespace ? `${type.namespace}.${type.name}` : type.name
  if (USAGE[name]) return { code: USAGE[name].code, guide: USAGE[name].guide }

  const guide = GUIDES.find(([pattern]) => pattern.test(name))?.[1]
  const constructor = type.kind === 'attribute' && type.members?.find((x) => x.kind === 'constructor')
  const code = constructor ? `[${type.name.replace(/Attribute$/, '')}${constructor.signature.slice(constructor.signature.indexOf('(')).replace('()', '')}]` : undefined
  return code || guide ? { code, guide } : undefined
}
