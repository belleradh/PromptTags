export const MODULE_NAME = 'promptTags';

/** Display groups, in render order. */
export const GROUPS = [
    { id: 'character', label: 'Character & world' },
    { id: 'instructions', label: 'Instructions' },
    { id: 'injected', label: 'Injected blocks' },
    { id: 'advanced', label: 'Advanced' },
];

/**
 * The single source of truth for what can be tagged.
 *
 * `id` doubles as the Chat Completion prompt identifier (see the systemPrompts array in
 * openai.js and chatCompletionDefaultPrompts in PromptManager.js). `storyVar` is the matching
 * Text Completion story-string variable, or null when the section has no story-string equivalent.
 */
export const SECTIONS = [
    { id: 'worldInfoBefore', label: 'World Info (before)', tag: 'world_info', storyVar: 'wiBefore', group: 'character', enabled: true },
    { id: 'worldInfoAfter', label: 'World Info (after)', tag: 'world_info', storyVar: 'wiAfter', group: 'character', enabled: true },
    { id: 'charDescription', label: 'Character Description', tag: 'character_description', storyVar: 'description', group: 'character', enabled: true },
    { id: 'charPersonality', label: 'Personality', tag: 'character_personality', storyVar: 'personality', group: 'character', enabled: true },
    { id: 'scenario', label: 'Scenario', tag: 'scenario', storyVar: 'scenario', group: 'character', enabled: true },
    { id: 'personaDescription', label: 'Persona', tag: 'persona', storyVar: 'persona', group: 'character', enabled: true },

    { id: 'main', label: 'Main Prompt', tag: 'system_prompt', storyVar: 'system', group: 'instructions', enabled: false },
    { id: 'nsfw', label: 'Auxiliary Prompt', tag: 'auxiliary_prompt', storyVar: null, group: 'instructions', enabled: false },
    { id: 'jailbreak', label: 'Post-History Instructions', tag: 'post_history_instructions', storyVar: null, group: 'instructions', enabled: false },
    { id: 'enhanceDefinitions', label: 'Enhance Definitions', tag: 'enhance_definitions', storyVar: null, group: 'instructions', enabled: false },

    { id: 'summary', label: 'Summary', tag: 'summary', storyVar: null, group: 'injected', enabled: false },
    { id: 'authorsNote', label: "Author's Note", tag: 'authors_note', storyVar: null, group: 'injected', enabled: false },
    { id: 'vectorsMemory', label: 'Vector Memory', tag: 'vector_memory', storyVar: null, group: 'injected', enabled: false },
    { id: 'vectorsDataBank', label: 'Data Bank', tag: 'data_bank', storyVar: null, group: 'injected', enabled: false },
    { id: 'smartContext', label: 'Smart Context', tag: 'smart_context', storyVar: null, group: 'injected', enabled: false },

    { id: 'groupNudge', label: 'Group Nudge', tag: 'group_nudge', storyVar: null, group: 'advanced', enabled: false },
    { id: 'bias', label: 'Author Bias', tag: 'bias', storyVar: null, group: 'advanced', enabled: false },
    { id: 'impersonate', label: 'Impersonation Prompt', tag: 'impersonation', storyVar: null, group: 'advanced', enabled: false },
    { id: 'quietPrompt', label: 'Quiet Prompt', tag: 'instruction', storyVar: null, group: 'advanced', enabled: false },

    // Text Completion only: examples are per-message in Chat Completion, so there is no
    // single identifier to hang a block tag on.
    { id: 'mesExamples', label: 'Example Messages (Text Completion only)', tag: 'example_messages', storyVar: 'mesExamples', group: 'advanced', enabled: false, textCompletionOnly: true },
];

export const SECTION_IDS = SECTIONS.map(s => s.id);

/**
 * Identifiers that must never be wrapped, because preparePrompt sees them once per message
 * rather than once per block. Wrapping these would tag every individual chat message.
 */
const PER_MESSAGE_PATTERNS = [
    /^chatHistory-\d+$/,
    /^dialogueExamples /,
    /^toolCall-/,
];

export function isPerMessageIdentifier(identifier) {
    return PER_MESSAGE_PATTERNS.some(pattern => pattern.test(String(identifier ?? '')));
}

export function getSection(id) {
    return SECTIONS.find(section => section.id === id) ?? null;
}

/** Default rule set: every section keyed by id, with its shipped tag and enabled state. */
export function createDefaultRules() {
    const rules = {};
    for (const section of SECTIONS) {
        rules[section.id] = {
            enabled: section.enabled,
            tag: section.tag,
            template: '',
            advanced: false,
        };
    }
    return rules;
}
