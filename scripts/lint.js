import { readdirSync, readFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { spawnSync } from 'node:child_process';

const files = ['index.js', 'playwright.config.js'];

function collect(directory) {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
        const path = join(directory, entry.name);
        if (entry.isDirectory()) {
            collect(path);
        } else if (extname(path) === '.js') {
            files.push(path);
        }
    }
}

for (const directory of ['src', 'test']) {
    collect(directory);
}

let failed = false;
for (const file of files) {
    const source = readFileSync(file, 'utf8');
    if (/\t/.test(source) || /[ \t]+$/m.test(source)) {
        console.error(`${file}: tabs or trailing whitespace found`);
        failed = true;
    }

    const check = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
    if (check.status !== 0) {
        console.error(check.stderr || check.stdout);
        failed = true;
    }
}

if (failed) {
    process.exitCode = 1;
} else {
    console.log(`Checked ${files.length} JavaScript files.`);
}
