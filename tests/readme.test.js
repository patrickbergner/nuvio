'use strict';
/**
 * Runs what the READMEs tell people to paste.
 */

const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const { ROOT, compile, problems } = require('./helpers');

const FILES = ['README.md', 'ideas/multi-toggle/README.md', 'ideas/sidebar-nav/README.md'];

for (const file of FILES) {
    const markdown = fs.readFileSync(path.join(ROOT, file), 'utf8');
    for (const { index, 1: block } of markdown.matchAll(/^```scss\n([\s\S]*?)^```$/gm)) {
        const line = markdown.slice(0, index).split('\n').length;
        test(`${file}:${line} – the Sass snippet compiles`, () => {
            // An idea on its own proves nothing until Nuvio's tokens are there.
            const { css, warnings } = compile(/@use "nuvio(?:"|\/app"|\/src\/)/.test(block) ? block : `@use "nuvio";\n${block}`);
            assert.deepEqual(warnings, []);
            assert.deepEqual(problems(css), []);
        });
    }
}

test('README.md links to sections the overview has', () => {
    const readme = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8');
    const overview = fs.readFileSync(path.join(ROOT, 'demos/01-overview/index.html'), 'utf8');
    const anchors = [...readme.matchAll(/github\.io\/nuvio\/#([\w-]+)/g)].map(match => match[1]);
    assert.notEqual(anchors.length, 0);
    assert.deepEqual(anchors.filter(id => !overview.includes(`id="${id}"`)), []);
});

test('npm run palette repeats itself for a seed, and its output compiles', () => {
    const run = () => execFileSync(process.execPath, [path.join(ROOT, 'scripts/generate-palette.js'), '--seed=42'], { encoding: 'utf8' });
    const output = run();
    assert.equal(run(), output);

    // The Sass block, then the CSS for the navbar
    const result = compile(output.slice(output.indexOf('@use "nuvio" with (')));
    assert.deepEqual(result.warnings, []);
    assert.deepEqual(problems(result.css), []);
});
