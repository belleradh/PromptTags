import { installHook, uninstallHook } from './src/hook.js';
import { registerCommands } from './src/commands.js';
import { removeSettings, renderSettings } from './src/ui.js';
import { getSettings } from './src/settings.js';

let refresh = () => {};
let commandsRegistered = false;
const subscriptions = [];

function subscribe(eventType, handler) {
    if (!eventType) {
        return;
    }
    const { eventSource } = SillyTavern.getContext();
    eventSource.on(eventType, handler);
    subscriptions.push({ eventType, handler });
}

export function init() {
    const ctx = SillyTavern.getContext();
    const events = ctx.eventTypes;

    getSettings();
    refresh = renderSettings() ?? (() => {});

    if (!commandsRegistered) {
        registerCommands(() => refresh());
        commandsRegistered = true;
    }

    installHook();

    // The prompt manager is built lazily, so it may not exist yet when the app boots on
    // Text Completion. Re-attempting is cheap and idempotent.
    const retry = () => installHook();
    subscribe(events.APP_READY, retry);
    subscribe(events.MAIN_API_CHANGED, retry);
    subscribe(events.CHATCOMPLETION_SOURCE_CHANGED, retry);
    subscribe(events.SETTINGS_UPDATED, retry);

    // Character and chat scoped profiles change what is in force.
    subscribe(events.CHAT_CHANGED, () => {
        installHook();
        refresh();
    });
}

export function deactivate() {
    uninstallHook();
    removeSettings();

    const { eventSource } = SillyTavern.getContext();
    while (subscriptions.length) {
        const { eventType, handler } = subscriptions.pop();
        eventSource.removeListener(eventType, handler);
    }

    refresh = () => {};
}
