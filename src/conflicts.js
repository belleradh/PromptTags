// Defaults as shipped in openai.js (default_wi_format / default_personality_format /
// default_scenario_format). A non-default value means the section already carries a wrapper,
// so adding tags on top of it would nest them.
export const DEFAULT_WI_FORMAT = '{0}';
export const DEFAULT_PERSONALITY_FORMAT = '{{personality}}';
export const DEFAULT_SCENARIO_FORMAT = '{{scenario}}';

export const FIX_WI_FORMAT = 'wi_format';
export const FIX_PERSONALITY_FORMAT = 'personality_format';
export const FIX_SCENARIO_FORMAT = 'scenario_format';

/**
 * Finds settings that would double-wrap a section this profile already tags.
 *
 * @param {{wiFormat: string, personalityFormat: string, scenarioFormat: string,
 *          storyString: string, rules: Record<string, object>}} input
 * @returns {Array<{id: string, message: string, fix: string|null}>}
 */
export function detectConflicts(input) {
    const { rules = {} } = input;
    const found = [];
    const on = id => !!rules[id]?.enabled;

    if ((on('worldInfoBefore') || on('worldInfoAfter')) && String(input.wiFormat ?? DEFAULT_WI_FORMAT) !== DEFAULT_WI_FORMAT) {
        found.push({
            id: FIX_WI_FORMAT,
            message: 'World Info Format already adds formatting. Prompt Tags would create nested wrappers.',
            fix: FIX_WI_FORMAT,
        });
    }

    if (on('charPersonality') && String(input.personalityFormat ?? DEFAULT_PERSONALITY_FORMAT) !== DEFAULT_PERSONALITY_FORMAT) {
        found.push({
            id: FIX_PERSONALITY_FORMAT,
            message: 'Personality Format already adds formatting. Prompt Tags would create nested wrappers.',
            fix: FIX_PERSONALITY_FORMAT,
        });
    }

    if (on('scenario') && String(input.scenarioFormat ?? DEFAULT_SCENARIO_FORMAT) !== DEFAULT_SCENARIO_FORMAT) {
        found.push({
            id: FIX_SCENARIO_FORMAT,
            message: 'Scenario Format already adds formatting. Prompt Tags would create nested wrappers.',
            fix: FIX_SCENARIO_FORMAT,
        });
    }

    const storyString = String(input.storyString ?? '');
    if (/^\s*#{1,6}\s+\S/m.test(storyString)) {
        found.push({
            id: 'story_string_headers',
            message: 'The context template adds Markdown headings. Tagged sections will remain inside them.',
            fix: null,
        });
    }

    return found;
}

/** Reads the live values and reports what currently conflicts. */
export function detectLiveConflicts(rules) {
    const ctx = SillyTavern.getContext();
    return detectConflicts({
        wiFormat: ctx.chatCompletionSettings?.wi_format,
        personalityFormat: ctx.chatCompletionSettings?.personality_format,
        scenarioFormat: ctx.chatCompletionSettings?.scenario_format,
        storyString: ctx.powerUserSettings?.context?.story_string,
        rules,
    });
}

/** Resets one of the overlapping format settings back to its shipped default. */
export function applyFix(fix) {
    const ctx = SillyTavern.getContext();
    const settings = ctx.chatCompletionSettings;
    if (!settings) {
        return false;
    }

    switch (fix) {
        case FIX_WI_FORMAT:
            settings.wi_format = DEFAULT_WI_FORMAT;
            break;
        case FIX_PERSONALITY_FORMAT:
            settings.personality_format = DEFAULT_PERSONALITY_FORMAT;
            break;
        case FIX_SCENARIO_FORMAT:
            settings.scenario_format = DEFAULT_SCENARIO_FORMAT;
            break;
        default:
            return false;
    }

    // Keep the visible inputs in step with the values we just changed.
    const inputId = {
        [FIX_WI_FORMAT]: '#wi_format_textarea',
        [FIX_PERSONALITY_FORMAT]: '#personality_format_textarea',
        [FIX_SCENARIO_FORMAT]: '#scenario_format_textarea',
    }[fix];
    const input = inputId && typeof document !== 'undefined' ? document.querySelector(inputId) : null;
    if (input) {
        input.value = settings[fix];
        if (typeof Event === 'function') {
            input.dispatchEvent(new Event('input', { bubbles: true }));
        }
    }

    ctx.saveSettingsDebounced();
    return true;
}
