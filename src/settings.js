import { createDefaultRules, MODULE_NAME, SECTION_IDS } from './sections.js';

export const DEFAULT_PROFILE = 'Default';

/** Sentinel meaning "fall through to the next scope". */
export const INHERIT = '';

function context() {
    return SillyTavern.getContext();
}

function createDefaultSettings() {
    return {
        enabled: true,
        activeProfile: DEFAULT_PROFILE,
        profiles: {
            [DEFAULT_PROFILE]: { rules: createDefaultRules() },
        },
        storyStringBackup: null,
    };
}

/** Reads the settings blob, seeding defaults and healing anything missing. */
export function getSettings() {
    const ctx = context();
    const all = ctx.extensionSettings;

    if (!all[MODULE_NAME] || typeof all[MODULE_NAME] !== 'object') {
        all[MODULE_NAME] = createDefaultSettings();
        ctx.saveSettingsDebounced();
        return all[MODULE_NAME];
    }

    const settings = all[MODULE_NAME];
    const defaults = createDefaultSettings();

    for (const key of Object.keys(defaults)) {
        if (settings[key] === undefined) {
            settings[key] = defaults[key];
        }
    }

    if (!settings.profiles || typeof settings.profiles !== 'object' || !Object.keys(settings.profiles).length) {
        settings.profiles = defaults.profiles;
    }
    if (!settings.profiles[settings.activeProfile]) {
        settings.activeProfile = Object.keys(settings.profiles)[0];
    }

    return settings;
}

export function save() {
    context().saveSettingsDebounced();
}

export function listProfiles() {
    return Object.keys(getSettings().profiles);
}

/**
 * Fills in any rule the stored profile is missing, so a profile saved by an older version
 * still works after new sections are added.
 */
export function normalizeRules(rules) {
    const complete = createDefaultRules();
    for (const [id, rule] of Object.entries(rules ?? {})) {
        complete[id] = {
            enabled: !!rule?.enabled,
            tag: String(rule?.tag ?? complete[id]?.tag ?? ''),
            template: String(rule?.template ?? ''),
            advanced: !!rule?.advanced,
        };
    }
    return complete;
}

function chatOverride() {
    return context().chatMetadata?.[MODULE_NAME]?.profile ?? INHERIT;
}

function characterOverride() {
    const ctx = context();
    const character = ctx.characters?.[ctx.characterId];
    return character?.data?.extensions?.[MODULE_NAME]?.profile ?? INHERIT;
}

/**
 * Resolves which profile is in force. Chat scope beats character scope, which beats the
 * globally selected profile.
 * @returns {{name: string, scope: 'chat'|'character'|'global'}}
 */
export function resolveProfile() {
    const settings = getSettings();
    const profiles = settings.profiles;

    const fromChat = chatOverride();
    if (fromChat && profiles[fromChat]) {
        return { name: fromChat, scope: 'chat' };
    }

    const fromCharacter = characterOverride();
    if (fromCharacter && profiles[fromCharacter]) {
        return { name: fromCharacter, scope: 'character' };
    }

    return { name: settings.activeProfile, scope: 'global' };
}

/** The rule set that should be applied right now. */
export function getActiveRules() {
    const settings = getSettings();
    const { name } = resolveProfile();
    return normalizeRules(settings.profiles[name]?.rules);
}

/**
 * Returns the live rules object for a profile, healing anything missing **in place**.
 *
 * Object identity matters here: the settings UI holds on to this object and writes edits
 * straight into it, so replacing it would detach those edits from the saved settings.
 */
export function getEditableRules(profileName) {
    const settings = getSettings();
    const profile = settings.profiles[profileName];
    if (!profile) {
        return null;
    }

    if (!profile.rules || typeof profile.rules !== 'object') {
        profile.rules = createDefaultRules();
        return profile.rules;
    }

    for (const [id, fallback] of Object.entries(createDefaultRules())) {
        const existing = profile.rules[id];

        if (!existing || typeof existing !== 'object') {
            profile.rules[id] = { ...fallback };
            continue;
        }

        if (typeof existing.enabled !== 'boolean') {
            existing.enabled = fallback.enabled;
        }
        if (typeof existing.tag !== 'string') {
            existing.tag = fallback.tag;
        }
        if (typeof existing.template !== 'string') {
            existing.template = '';
        }
        if (typeof existing.advanced !== 'boolean') {
            existing.advanced = false;
        }
    }

    return profile.rules;
}

export function isEnabled() {
    return !!getSettings().enabled;
}

export function setEnabled(value) {
    getSettings().enabled = !!value;
    save();
}

export function setActiveProfile(name) {
    const settings = getSettings();
    if (!settings.profiles[name]) {
        return false;
    }
    settings.activeProfile = name;
    save();
    return true;
}

export function createProfile(name, sourceName = null) {
    const settings = getSettings();
    const trimmed = String(name ?? '').trim();
    if (!trimmed || settings.profiles[trimmed]) {
        return false;
    }

    const source = sourceName && settings.profiles[sourceName]
        ? normalizeRules(settings.profiles[sourceName].rules)
        : createDefaultRules();

    settings.profiles[trimmed] = { rules: structuredClone(source) };
    save();
    return true;
}

export function renameProfile(from, to) {
    const settings = getSettings();
    const trimmed = String(to ?? '').trim();
    if (!settings.profiles[from] || !trimmed || settings.profiles[trimmed]) {
        return false;
    }

    settings.profiles[trimmed] = settings.profiles[from];
    delete settings.profiles[from];

    if (settings.activeProfile === from) {
        settings.activeProfile = trimmed;
    }
    save();
    return true;
}

export function deleteProfile(name) {
    const settings = getSettings();
    if (!settings.profiles[name] || Object.keys(settings.profiles).length <= 1) {
        return false;
    }

    delete settings.profiles[name];
    if (settings.activeProfile === name) {
        settings.activeProfile = Object.keys(settings.profiles)[0];
    }
    save();
    return true;
}

export async function setCharacterProfile(name) {
    const ctx = context();
    if (ctx.characterId === undefined || ctx.characterId === null) {
        return false;
    }
    await ctx.writeExtensionField(Number(ctx.characterId), MODULE_NAME, name ? { profile: name } : {});
    return true;
}

export function setChatProfile(name) {
    const ctx = context();
    if (!ctx.chatMetadata) {
        return false;
    }
    ctx.chatMetadata[MODULE_NAME] = name ? { profile: name } : {};
    ctx.saveMetadataDebounced();
    return true;
}

export function exportProfiles() {
    const settings = getSettings();
    return JSON.stringify({
        format: 'sillybunny-prompt-tags',
        version: 1,
        activeProfile: settings.activeProfile,
        profiles: settings.profiles,
    }, null, 4);
}

/**
 * Merges profiles from an exported blob. Colliding names get a numeric suffix rather than
 * overwriting what the user already has.
 * @returns {{imported: string[], error: string|null}}
 */
export function importProfiles(json) {
    let parsed;
    try {
        parsed = JSON.parse(json);
    } catch {
        return { imported: [], error: 'That is not valid JSON.' };
    }

    if (parsed?.format !== 'sillybunny-prompt-tags' || !parsed?.profiles) {
        return { imported: [], error: 'That file is not a Prompt Tags export.' };
    }

    const settings = getSettings();
    const imported = [];

    for (const [name, profile] of Object.entries(parsed.profiles)) {
        const rules = normalizeRules(profile?.rules);
        if (!Object.keys(rules).some(id => SECTION_IDS.includes(id))) {
            continue;
        }

        let target = name;
        let suffix = 2;
        while (settings.profiles[target]) {
            target = `${name} (${suffix++})`;
        }

        settings.profiles[target] = { rules };
        imported.push(target);
    }

    if (imported.length) {
        save();
    }
    return { imported, error: imported.length ? null : 'No profiles found in that file.' };
}
