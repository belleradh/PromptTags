import { applyTagsToStoryString, stripTagsFromStoryString } from './story-string.js';
import { getSettings, save } from './settings.js';

const STORY_STRING_INPUT = '#context_story_string';

function context() {
    return SillyTavern.getContext();
}

export function getStoryString() {
    return String(context().powerUserSettings?.context?.story_string ?? '');
}

/**
 * Writes the story string back. The visible textarea is updated and an input event dispatched
 * so the app's own handler persists it exactly as if the user had typed it.
 */
function setStoryString(value) {
    const ctx = context();
    if (!ctx.powerUserSettings?.context) {
        return false;
    }

    ctx.powerUserSettings.context.story_string = value;

    const input = document.querySelector(STORY_STRING_INPUT);
    if (input) {
        input.value = value;
        input.dispatchEvent(new Event('input', { bubbles: true }));
    }

    ctx.saveSettingsDebounced();
    return true;
}

function activePresetName() {
    try {
        return context().getPresetManager('context')?.getSelectedPresetName() ?? '';
    } catch {
        return '';
    }
}

/**
 * Rewrites the active context template so each enabled section is tagged.
 * @returns {{ok: boolean, applied: Array, skipped: Array, changed: boolean, error?: string}}
 */
export function applyTags(rules) {
    const before = getStoryString();
    if (!before) {
        return { ok: false, applied: [], skipped: [], changed: false, error: 'No context template is loaded.' };
    }

    const result = applyTagsToStoryString(before, rules);
    if (!result.changed) {
        return { ok: true, ...result };
    }

    const settings = getSettings();
    settings.storyStringBackup = { storyString: before, preset: activePresetName() };
    save();

    if (!setStoryString(result.storyString)) {
        return { ok: false, applied: [], skipped: [], changed: false, error: 'Could not write to the context template.' };
    }

    return { ok: true, ...result };
}

export function hasBackup() {
    return !!getSettings().storyStringBackup?.storyString;
}

export function getBackup() {
    return getSettings().storyStringBackup;
}

/**
 * Puts the previous story string back verbatim. Falls back to stripping our wrappers when no
 * backup was stored (for instance after the settings were reset).
 */
export function restore(rules) {
    const settings = getSettings();
    const backup = settings.storyStringBackup;

    if (backup?.storyString) {
        if (!setStoryString(backup.storyString)) {
            return { ok: false, error: 'Could not write to the context template.' };
        }
        settings.storyStringBackup = null;
        save();
        return { ok: true, exact: true, preset: backup.preset };
    }

    const stripped = stripTagsFromStoryString(getStoryString(), rules);
    if (!stripped.changed) {
        return { ok: false, error: 'Nothing to restore.' };
    }
    if (!setStoryString(stripped.storyString)) {
        return { ok: false, error: 'Could not write to the context template.' };
    }
    return { ok: true, exact: false };
}

/**
 * Saves a tagged copy as a brand new context preset, leaving the current one untouched.
 */
export async function saveAsPreset(name, rules) {
    const trimmed = String(name ?? '').trim();
    if (!trimmed) {
        return { ok: false, error: 'Give the preset a name.' };
    }

    const ctx = context();
    const manager = ctx.getPresetManager('context');
    if (!manager) {
        return { ok: false, error: 'The context preset manager is unavailable.' };
    }

    const current = manager.getPresetSettings(manager.getSelectedPresetName());
    if (!current) {
        return { ok: false, error: 'Could not read the current context template.' };
    }

    const data = structuredClone(current);
    const result = applyTagsToStoryString(String(data.story_string ?? ''), rules);
    data.story_string = result.storyString;
    data.name = trimmed;

    await manager.savePreset(trimmed, data);
    return { ok: true, applied: result.applied, skipped: result.skipped, name: trimmed };
}
