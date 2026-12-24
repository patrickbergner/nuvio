'use strict';
/**
 * Checks the 16 files in dist/ with a CSS parser. Run `npm run build` first.
 */

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const { ROOT, customProperties, declarations, problems } = require('./helpers');

const DIST = path.join(ROOT, 'dist');
const NAMES = ['nuvio', 'nuvio-base'].flatMap(set => ['', '-prefer', '-light', '-dark'].map(mode => set + mode));
const read = file => fs.readFileSync(path.join(DIST, file), 'utf8');

// What has no unprefixed form that every supported browser knows.
const PREFIXES = new Set([
    '-webkit-font-smoothing', '-moz-osx-font-smoothing', '-webkit-text-size-adjust', '-webkit-touch-callout', '-webkit-user-select',
    '-webkit-details-marker', '-webkit-progress-bar', '-webkit-progress-value', ':-moz-progress-bar', '-moz-progress-bar',
    '-webkit-slider-runnable-track', '-webkit-slider-thumb', ':-moz-range-track', '-moz-range-track', ':-moz-range-thumb', '-moz-range-thumb',
]);

test('dist/ holds an expanded and a minified file per bundle, and nothing else', () => {
    assert.deepEqual(fs.readdirSync(DIST).sort(), NAMES.flatMap(name => [`${name}.css`, `${name}.min.css`]).sort());
});

for (const name of NAMES) {
    // The two are built separately, so a step that damages one of them – the purge
    // of the base bundles edits both as text – shows up as a difference.
    test(`${name}.min.css declares exactly what ${name}.css does`, () => {
        assert.deepEqual(declarations(read(`${name}.min.css`)), declarations(read(`${name}.css`)));
    });

    for (const file of [`${name}.css`, `${name}.min.css`]) {
        test(`${file} is sound`, () => {
            const css = read(file);
            assert.deepEqual(problems(css), []);
            // A byte-order mark or @charset breaks the first rule once the file is
            // inlined or concatenated. Sass adds one for any non-ASCII character.
            assert.deepEqual(css.match(/[^\x00-\x7f]|@charset/g), null);
            // PurgeCSS, which the README recommends, drops rules with :where().
            assert.deepEqual(css.match(/:where\(/g), null);
            // A prefix no supported browser needs is dead weight, and a dead
            // selector has to be written once per color and state.
            const prefixes = new Set(css.match(/(?<![\w-])-(?:webkit|moz|ms|o)-[\w-]+|:-(?:moz|ms)-[\w-]+/g));
            assert.deepEqual([...prefixes].filter(prefix => !PREFIXES.has(prefix)), []);
        });

        if (name.startsWith('nuvio-base')) {
            test(`${file} carries no unused token`, () => {
                const css = read(file);
                const { declared } = customProperties(css);
                assert.deepEqual([...declared].filter(token => !css.includes(`var(${token}`)), []);
            });
        }
    }
}
