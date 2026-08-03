---
name: Prompt Tags
description: A clear, native-feeling settings tool for prompt section wrappers.
colors:
  warning-amber: "oklch(68% 0.14 65)"
typography:
  body:
    fontFamily: "inherit"
    fontSize: "1rem"
    fontWeight: 400
    lineHeight: 1.45
  label:
    fontFamily: "inherit"
    fontSize: "0.9rem"
    fontWeight: 600
    lineHeight: 1.3
  mono:
    fontFamily: "var(--monoFontFamily, ui-monospace, monospace)"
    fontSize: "0.9rem"
    fontWeight: 400
    lineHeight: 1.4
rounded:
  sm: "6px"
  md: "8px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "12px"
  lg: "16px"
---

# Design System: Prompt Tags

## Overview

**Creative North Star: "The Native Workbench"**

Prompt Tags should feel like a well-organized part of SillyBunny, not a separate application placed inside it. The interface inherits the active host theme and uses hierarchy, spacing, and familiar controls to make a dense configuration task easier to scan.

The layout is compact without becoming cryptic. Common settings stay visible, advanced settings wait behind explicit disclosure, and every state is explained in task language. The system rejects decorative branding, LLM-style metacommentary, and controls that require users to guess from icons alone.

**Key Characteristics:**

- Native to the active SillyBunny theme
- Restrained, compact, and readable
- Semantic and fully keyboard operable
- Clear about profile scope and consequences

## Colors

The host theme owns the palette. Prompt Tags adds color only when a warning or active state needs it.

### Primary

- **Host Accent:** SillyBunny's quote or accent color marks selected controls and visible keyboard focus.

### Neutral

- **Host Text, Surface, and Border:** SillyBunny theme variables provide all text, field, surface, and divider colors.
- **Warning Amber:** The warning token provides a fallback for validation and conflict states when the host has no warning color.

### Named Rules

**The Host Owns the Theme Rule.** Never force light or dark colors. Every normal surface and control inherits SillyBunny's active theme.

**The State-Only Accent Rule.** Accent color communicates focus, selection, validation, or conflict. It is never decoration.

## Typography

**Display Font:** Inherited host sans-serif
**Body Font:** Inherited host sans-serif
**Label/Mono Font:** SillyBunny mono family with a system monospace fallback

**Character:** Typography is familiar and utilitarian. The host font handles all prose and controls; monospace is reserved for tag names and wrapper templates.

### Hierarchy

- **Headline** (600, 1rem, 1.3): Settings section titles.
- **Title** (600, 0.9rem, 1.3): Group names and field labels.
- **Body** (400, 1rem, 1.45): Explanations, statuses, and warnings, capped near 70 characters when practical.
- **Label** (600, 0.9rem, normal case): Compact form labels without forced uppercase.

### Named Rules

**The Code Looks Like Code Rule.** Only tag names, macros, and wrapper templates use monospace.

## Elevation

The interface is flat. Grouping comes from spacing, thin host-colored borders, and lightly tinted state backgrounds. It adds no decorative shadows.

### Named Rules

**The Flat-by-Default Rule.** A settings drawer does not need floating surfaces. Use borders and spacing before adding elevation.

## Components

### Buttons

- **Shape:** Familiar host button treatment with gently curved corners (6px minimum).
- **Primary:** Text labels describe outcomes; icons may support labels but never replace them for important actions.
- **Hover / Focus:** Host hover behavior plus an unambiguous 2px focus outline. Disabled buttons remain visible and use the native `disabled` state.
- **Secondary:** Low-emphasis actions use the host menu-button vocabulary without decorative color.

### Cards / Containers

- **Corner Style:** Compact curves (8px) only for warnings and bounded status areas.
- **Background:** Transparent or a subtle host-derived tint.
- **Shadow Strategy:** None.
- **Border:** One-pixel host border when a boundary improves comprehension.
- **Internal Padding:** 8px to 12px, based on information density.

### Inputs / Fields

- **Style:** Native SillyBunny fields with explicit labels and full-width behavior on narrow screens.
- **Focus:** A visible 2px outline using the host accent.
- **Error / Disabled:** `aria-invalid`, an associated message, and native disabled semantics. Color never carries the state alone.

### Navigation

- **Style:** The extension uses SillyBunny's inline drawer. The drawer trigger exposes its expanded state, and section groups use semantic disclosure controls with clear enabled counts.

### Section Rule

Each rule keeps its checkbox, name, tag field, and custom-wrapper action together. Common rules begin open; less-used groups remain one click away.

### Effective State Overview

The drawer starts with a compact status strip for the effective profile, its source, the current preset, and autosave state. Scope selectors follow runtime precedence from chat to default and explain inherited or shadowed assignments in text.

### Preset Overrides

Known prompt rows display the effective profile rule and remain read-only until Override is enabled. Preset-only prompts use ordinary editable controls. Inherited, overridden, and custom states always have text labels; disabled overrides remain visible when filtering to overrides. Search filters presentation only, never bulk-action scope.

**The Two Bulk Actions Rule.** Disable all effective tags creates explicit disabled overrides where needed. Remove all overrides deletes preset ownership and clearly states that known prompts return to profile behavior.

## Do's and Don'ts

### Do:

- **Do** inherit SillyBunny's active theme and established control vocabulary.
- **Do** keep common sections open and place specialized sections behind semantic disclosure.
- **Do** show which profile is being edited and why another profile may be active.
- **Do** provide visible labels, focus, and consequences for every action.

### Don't:

- **Don't** use LLM-style metacommentary, hype, or unsupported claims.
- **Don't** repeat headings or explain the writing instead of helping with the task.
- **Don't** introduce a separate visual identity that clashes with SillyBunny's settings interface.
- **Don't** show dense walls of controls with no indication of what is common, advanced, inherited, or currently active.
- **Don't** use icon-only actions without accessible names, visible focus, or clear consequences.
- **Don't** use gradient text, glassmorphism, colored side stripes, nested cards, or decorative motion.
