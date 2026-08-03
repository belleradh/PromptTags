# Prompt Tags

Prompt Tags adds XML-style boundaries around SillyBunny prompt sections. This makes sections such as World Info, Character Description, and Persona explicit without changing their contents.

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

## Install

In SillyBunny, open **Extensions**, choose **Install Extension**, and paste:

```text
https://github.com/platberlitz/SillyBunny-PromptTags.git
```

Reload SillyBunny after installation. You will find **Prompt Tags** in the Extensions settings panel.

To install from the command line instead:

```sh
git clone https://github.com/platberlitz/SillyBunny-PromptTags.git \
  SillyBunny/data/<your-user>/extensions/SillyBunny-PromptTags
```

## Quick start

1. Open **Extensions → Prompt Tags**.
2. Leave **Enable prompt tags** on.
3. Open **Character & world** and review the enabled sections.
4. Change a tag name if needed. Profile changes save automatically.

The default profile tags these six sections:

- World Info before and after
- Character Description
- Personality
- Scenario
- Persona

Blank sections are skipped, so the extension does not add empty tag pairs. Chat Completion uses the profile automatically when SillyBunny builds the prompt.

## Configure sections

Each section has an on/off checkbox and a tag name. For example, changing the Character Description tag to `character_card` produces:

```xml
<character_card>
…character description…
</character_card>
```

Choose **Custom wrapper** when a tag name is not enough. Put `{{content}}` where the section text belongs:

```xml
<world_info source="lorebook" priority="high">
{{content}}
</world_info>
```

SillyBunny macros such as `{{char}}` and `{{user}}` work inside a custom wrapper. Prompt Tags resolves macros in the wrapper but leaves the section body unchanged.

The Character & World group starts open. Instructions, Injected Blocks, and Advanced stay collapsed until you need them.

## Profiles and overrides

A profile is a named set of section rules. A new profile starts as a copy of the profile you are editing. Use the profile editor to create, rename, import, export, or delete profiles.

You can assign profiles at three levels:

1. **This chat**
2. **This character**
3. **Default profile**

Chat overrides take priority over character overrides. Character overrides take priority over the default. The status below the selectors shows which profile SillyBunny is currently using and which profile you are editing.

Exports are JSON files that contain all profiles. Importing a file never overwrites a profile with the same name; the imported profile receives a numbered suffix instead.

## Text Completion

Text Completion builds its prompt from the active context template. Prompt Tags offers three ways to work with it:

- **Save tagged copy** creates a new context preset and leaves the active preset unchanged.
- **Update current template** adds the edited profile's tags to the active template and stores the previous template for recovery.
- **Restore previous template** restores that saved copy. If no copy is available, Prompt Tags removes wrappers that match the edited profile.

Existing `{{#if}}` guards stay in place, so empty sections still render nothing. If a template omits a section or uses the same variable more than once, Prompt Tags leaves that section alone and records the reason in the browser console.

## Conflicting formatting

SillyBunny can also format World Info, Personality, and Scenario. If one of those settings would create nested wrappers, Prompt Tags shows a warning. **Reset format** restores the overlapping setting to its SillyBunny default.

Prompt Tags also warns when the active context template adds Markdown headings around sections. It does not remove those headings automatically.

## Slash commands

| Command | Result |
|---|---|
| `/prompttags on\|off\|toggle` | Enables, disables, or toggles Prompt Tags. With no argument, it toggles. |
| `/prompttags-set section=charDescription tag=character_card` | Changes one section in the default profile. Add `enabled=true` or `enabled=false` to change its state. |
| `/prompttags-profile Terse` | Changes the default profile. With no name, it reports the effective profile. |

## Limits

- Chat History and Dialogue Examples are not wrapped as blocks in Chat Completion. SillyBunny builds them one message at a time, so block wrapping would tag every message separately.
- Individual World Info entries are not wrapped. A SillyBunny Regex script with **World Info** placement and **Only Format Prompt** can handle individual entries.

## Technical notes

Prompt Tags wraps content inside `PromptManager.preparePrompt`, after wrapper macros resolve. The tags remain inside message content through SillyBunny's prompt post-processing modes, including **Single user message**. Prompt Manager token counts include the tags.

## Development

Run the test suite with:

```sh
npm test
```

The tests cover section wrapping, macro handling, context-template rewriting, and profile resolution.
