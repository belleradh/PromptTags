# Product

## Register

product

## Users

Prompt Tags is for SillyBunny users who want clearer boundaries between prompt sections without maintaining wrappers by hand. New users need a safe first path through installation and setup. Experienced users need quick access to profiles, scope overrides, custom wrappers, and context-template tools.

## Product Purpose

Prompt Tags adds configurable XML-style wrappers to SillyBunny prompt sections. It should make the active configuration easy to understand, warn when other settings may add overlapping formatting, and let users apply or share their setup without changing prompt content.

Success means a new user can install the extension, understand what it changes, and enable the sections they need without reading implementation details. Existing users must keep their saved profiles, overrides, exports, commands, and prompt behavior.

## Brand Personality

Plain, practical, and precise. The interface should sound like a dependable tool: calm about risks, specific about outcomes, and respectful of the user's technical knowledge.

## Anti-references

- LLM-style metacommentary, hype, and claims that are not supported by the product.
- Explanations that repeat headings or discuss the writing instead of helping with the task.
- A separate visual identity that clashes with SillyBunny's settings interface.
- Dense walls of controls with no indication of what is common, advanced, inherited, or currently active.
- Icon-only actions without accessible names, visible focus, or clear consequences.

## Design Principles

- **Lead with the next useful action.** Installation and common section settings come before internals and edge cases.
- **Make scope visible.** Always show which profile is being edited and why a profile is active.
- **Distinguish inheritance from ownership.** Preset controls must show effective inherited values without implying that those values are stored on the preset.
- **Keep power available, not prominent.** Common settings stay open; specialized sections and custom wrappers use progressive disclosure.
- **Use SillyBunny's language and components.** The extension should feel native while improving hierarchy and accessibility.
- **Protect existing work.** Destructive actions require confirmation, and template changes explain their backup or copy behavior.

## Accessibility & Inclusion

Target WCAG 2.2 AA for the extension UI. Use semantic controls, complete keyboard operation, visible focus, programmatic labels and descriptions, sufficient state contrast, and responsive layouts that remain usable at narrow widths. Do not rely on color or pointer hover alone to communicate state.
