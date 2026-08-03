import { installHook, uninstallHook } from './src/hook.js';
import { registerCommands, setCommandsActive } from './src/commands.js';
import { removeSettings, renderSettings } from './src/ui.js';
import { getSettings } from './src/settings.js';
import { invalidatePresetCache } from './src/preset-store.js';

let refresh = () => {};
const subscriptions = [];
let initialized = false;

function subscribe(eventType, handler) {
    if (!eventType) {
        return;
    }
    const { eventSource } = SillyTavern.getContext();
    eventSource.on(eventType, handler);
    subscriptions.push({ eventType, handler });
}

export function init() {
    if (initialized) {
        const renderedRefresh = renderSettings();
        if (typeof renderedRefresh === 'function') {
            refresh = renderedRefresh;
        }
        registerCommands(() => refresh());
        installHook();
        return;
    }

    initialized = true;
    setCommandsActive(true);
    const ctx = SillyTavern.getContext();
    const events = ctx.eventTypes;

    getSettings();
    const renderedRefresh = renderSettings();
    if (typeof renderedRefresh === 'function') {
        refresh = renderedRefresh;
    }

    registerCommands(() => refresh());

    installHook();

    // The prompt manager is built lazily, so it may not exist yet when the app boots on
    // Text Completion. Re-attempting is cheap and idempotent.
    const retry = () => {
        // Equipping another preset swaps the stored rules and the prompt list behind them.
        invalidatePresetCache();
        installHook();
        registerCommands(() => refresh());
        refresh();
    };
    subscribe(events.APP_READY, retry);
    subscribe(events.MAIN_API_CHANGED, retry);
    subscribe(events.CHATCOMPLETION_SOURCE_CHANGED, retry);
    subscribe(events.SETTINGS_UPDATED, retry);
    subscribe(events.PRESET_CHANGED, retry);

    // Character and chat scoped profiles change what is in force.
    subscribe(events.CHAT_CHANGED, () => {
        invalidatePresetCache();
        installHook();
        refresh();
    });
}

export function deactivate() {
    if (!initialized) {
        return;
    }

    initialized = false;
    setCommandsActive(false);
    uninstallHook();
    removeSettings();

    const { eventSource } = SillyTavern.getContext();
    while (subscriptions.length) {
        const { eventType, handler } = subscriptions.pop();
        eventSource.removeListener(eventType, handler);
    }

    refresh = () => {};
}
