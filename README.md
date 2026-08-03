# Prompt Tags

A SillyBunny extension that wraps each part of your prompt in XML tags, so the model can tell
where your world info stops and your character description starts.

```xml
<world_info>
Eldoria is a kingdom of glass towers…
</world_info>
<character_description>
Seraphina is the guardian of the glade…
</character_description>
<persona>
I am a travelling bard.
</persona>
```

## Why

Models follow structured context noticeably better when the sections are delimited. SillyBunny
can already do some of this by hand, but not all of it:

- **Text Completion** lets you edit the context template's story string, so tags are possible —
  but you have to write them yourself, in every preset, without typos.
- **Chat Completion** only has wrapper settings for World Info, Scenario and Personality. There
  is **no** way to wrap the Character Description or the Persona, the World Info setting can't
  tell *before* from *after*, and Summary, Author's Note and vector memory have nothing at all.

This extension covers both, from one place.

## Install

Extensions → Install Extension, and paste the repository URL. Or clone it into your extensions
folder yourself:

```sh
git clone <repo-url> SillyBunny/data/<your-user>/extensions/SillyBunny-PromptTags
```

Then reload the page. The settings live in the Extensions panel under **Prompt Tags**.

## Using it

Out of the box it tags the six sections that describe who and where you are — World Info before
and after, Character Description, Personality, Scenario and Persona. Everything else is off until
you turn it on.

Each section has a checkbox and a tag name. Press the `</>` button on a row to switch it to a
full template instead, where `{{content}}` is where the section text goes:

```xml
<world_info source="lorebook" priority="high">
{{content}}
</world_info>
```

Macros work in templates — `{{char}}`, `{{user}}` and friends resolve in the wrapper. The section
body itself is never touched.

A section that is empty is skipped entirely, so you never get a bare `<persona></persona>` in the
prompt.

### Text Completion

Chat Completion is tagged automatically as the prompt is built. Text Completion assembles its
prompt from the context template, so the tags have to be written into it — that's what
**Apply to context template** does:

```handlebars
{{#if wiBefore}}{{wiBefore}}
{{/if}}
```
becomes
```handlebars
{{#if wiBefore}}<world_info>
{{wiBefore}}
</world_info>
{{/if}}
```

The `{{#if}}` guard is kept, so empty sections still render nothing. **Restore** puts the previous
template back exactly as it was, and **Save as new preset** writes a tagged copy to a new context
preset instead of changing the one you're using.

If a variable appears more than once in your template, or your template never mentions it, that
section is left alone and the reason is logged to the console.

### Profiles

Tag sets are saved as named profiles, which you can export to JSON and import again. A profile can
be pinned to a single character or a single chat — chat wins over character, which wins over the
globally selected profile.

### Conflicts

If a setting already wraps a section you're tagging, a warning appears with a one-click fix. This
catches the World Info / Scenario / Personality format settings — the bundled *Geechan* Chat
Completion presets set two of them — and context templates that add Markdown headings.

### Slash commands

| Command | Does |
|---|---|
| `/prompttags on\|off\|toggle` | Turns tagging on or off. No argument toggles. |
| `/prompttags-set section=charDescription tag=character_card` | Sets one section's tag; `enabled=` also works. |
| `/prompttags-profile Terse` | Switches profile. No argument reports the one in force. |

## How it works

Tagging happens inside `PromptManager.preparePrompt`, the one place where a section is visible
with its identifier and with macros already resolved. Two consequences worth knowing:

- The tags end up **inside** the message content, so they survive `squash_system_messages` and
  every prompt post-processing mode — including *Single user message*, which collapses the whole
  prompt into one message.
- Token counts in the Prompt Manager already include the tags, because they run through the same
  path.

## Not covered

- **Chat History and Dialogue Examples** aren't tagged as blocks. Those are built one message at
  a time, so wrapping there would tag every individual message rather than the block.
- **Individual World Info entries** — a Regex script with the World Info placement and
  *Only Format Prompt* already does that.

## Development

```sh
npm test
```

Runs `node --test` over the pure modules: tag wrapping, macro handling, story-string rewriting and
profile resolution.
