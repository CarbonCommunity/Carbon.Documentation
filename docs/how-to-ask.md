---
title: How to Ask
description: What to include when you ask for help, so people can answer you quickly.
search: false
---

# How to Ask for Help

The Carbon community is made up of volunteers. A clear question gets a fast answer. This page shows what to include, whether you run a server or write plugins.

## Quick checklist

Before you post, make sure your message has:

1. **A specific title or first line.** Not "Help" or "Not working".
2. **Your goal.** What are you trying to do?
3. **What you expected** to happen.
4. **What actually happened**, with the full error text.
5. **What you already tried.**
6. **Your versions** (see below).

## 1. Say what you are trying to do

Start with your real goal, not only the step you're stuck on. Someone may know a simpler way.

> **Unclear:** "I get an error when I try to get the player's position."
>
> **Clear:** "I'm making a `/home` command that teleports players to their sleeping bag. I want to block it near monuments, but getting the player's position throws an error."

## 2. Expected vs. actual

Describe both in one or two sentences each.

> **Expected:** Players with `home.use` who type `/home` are teleported to their bag.
>
> **Actual:** They get "You don't have permission" in chat, even after `c.grant user Bob home.use`.

## 3. Paste the full error

Copy the complete error from the server console or the log files in `carbon/logs`. Include the stack trace, not just the first line.

Paste text, not screenshots. Text can be searched and copied. Use screenshots only for visual problems, like UI in the wrong place.

Wrap code, configs and logs in a code block:

````text
```csharp
private void Init()
{
    permission.RegisterPermission("home.use", this);
}
```
````

If it's long, use a paste site and share the link.

## 4. List what you tried

Write down each thing you tried and what happened. "I tried everything" doesn't help anyone.

> 1. Checked the permission name in code and in `c.grant`. They match.
> 2. Ran `c.show user Bob`. The permission is listed.
> 3. Reloaded the plugin with `c.reload Home`. Same result.

## 5. Include your versions

Run `c.version` in the server console and paste the output. It shows your Carbon and Rust versions. Also mention:

- Your operating system (Windows or Linux) and host, if you use one.
- Whether you're on Carbon 2.x (stable) or a 3.0 edge build.
- Other plugins that might be involved. `c.plugins` lists everything loaded.

## For plugin developers

- **Share a small example.** Cut your code down to the few lines that show the problem. Don't paste a 500-line plugin.
- **Check the references first.** The [Hooks](/references/hooks/), [Commands](/references/commands/) and [ConVars](/references/convars/) lists answer many questions.
- **Name things exactly.** Say "`OnPlayerConnected` isn't called", not "it doesn't fire".

## Be a good member

- **Be patient and polite.** Nobody is on call. "Urgent" doesn't make answers come faster.
- **Reply to questions.** If someone asks for more detail, answer them.
- **Share the fix.** If you solve it yourself, post the solution so the next person finds it.

## Where to ask

- **Questions and help:** the [Carbon Discord](https://discord.gg/carbonmod).
- **Bugs in Carbon itself:** open an issue on [GitHub](https://github.com/CarbonCommunity/Carbon/issues) with the same details as above.

## Related

- [How to Read the Docs](/how-to-read)
- [Troubleshooting & FAQ](/owners/troubleshooting)
