import { isPerMessageIdentifier } from './sections.js';
import { applyWrap } from './wrap.js';
import { getActiveRules, isEnabled } from './settings.js';

let patch = null;

/**
 * Wraps one prepared prompt in place.
 *
 * Runs inside PromptManager.preparePrompt, which is the only point where a section is visible
 * with its identifier and with macros already substituted. Because the tags end up inside the
 * message content, they survive squashSystemMessages and every prompt post-processing mode.
 */
function transform(prepared) {
    if (!prepared || typeof prepared.content !== 'string') {
        return;
    }

    const identifier = prepared.identifier;
    // preparePrompt is also called once per chat-history message; wrapping those would tag
    // every individual message instead of the block.
    if (!identifier || isPerMessageIdentifier(identifier)) {
        return;
    }

    if (!isEnabled()) {
        return;
    }

    const rule = getActiveRules()[identifier];
    if (!rule?.enabled) {
        return;
    }

    const substitute = SillyTavern.getContext().substituteParams;
    prepared.content = applyWrap(prepared.content, rule, { substitute });
}

/**
 * Patches the live PromptManager instance. The instance is created once and never replaced
 * (setupChatCompletionPromptManager early-returns when it already exists), so a single patch
 * holds for the session. Safe to call repeatedly.
 * @returns {boolean} Whether the hook is installed.
 */
export function installHook() {
    const promptManager = SillyTavern.getContext()?.promptManager;
    if (!promptManager || typeof promptManager.preparePrompt !== 'function') {
        return false;
    }

    if (patch?.promptManager === promptManager) {
        return true;
    }

    // A different instance than we patched before: drop the stale patch first.
    if (patch) {
        uninstallHook();
    }

    const hadOwnProperty = Object.prototype.hasOwnProperty.call(promptManager, 'preparePrompt');
    const previous = promptManager.preparePrompt;
    const original = previous.bind(promptManager);

    promptManager.preparePrompt = function (prompt, originalContent = null) {
        const prepared = original(prompt, originalContent);
        try {
            transform(prepared);
        } catch (error) {
            console.error('[Prompt Tags] Failed to wrap a prompt section:', error);
        }
        return prepared;
    };

    patch = { promptManager, previous, hadOwnProperty };
    return true;
}

export function uninstallHook() {
    if (!patch) {
        return;
    }

    const { promptManager, previous, hadOwnProperty } = patch;
    if (hadOwnProperty) {
        promptManager.preparePrompt = previous;
    } else {
        // Removing the own property exposes the prototype method again.
        delete promptManager.preparePrompt;
    }

    patch = null;
}

export function isHookInstalled() {
    return !!patch;
}
