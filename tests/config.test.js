'use strict';
/**
 * Compiles Nuvio with the settings a consumer may change and checks the result.
 */

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const { ROOT, compile, declarations, problems } = require('./helpers');

const COLORS = ['primary', 'secondary', 'link', 'info', 'success', 'warning', 'danger', 'bright', 'dim'];

// Each set is a preset and the components that go with it.
const SETS = { full: ['config', 'includes-full'], app: ['config-app', 'includes-full'], base: ['config-base', 'includes-base'] };

const build = (settings, set = 'full') => compile([
    `@use "nuvio/src/${SETS[set][0]}"${settings && ` with (${settings})`};`,
    `@use "nuvio/src/${SETS[set][1]}";`,
].join('\n'));

// Compiles, and is free of warnings, undefined tokens and invalid values.
function sound(settings, set) {
    const { css, warnings } = build(settings, set);
    assert.deepEqual(warnings, []);
    assert.deepEqual(problems(css), []);
    return css;
}

// Fails unless the exact declaration is there, see declarations() for the form.
function declares(css, ...expected) {
    const all = new Set(declarations(css));
    assert.deepEqual(expected.filter(declaration => !all.has(declaration)), []);
}

// ── Colors ──────────────────────────────────────────────────────────────────
for (const color of COLORS) {
    test(`the ${color} color can be excluded`, () => {
        const css = sound(`$semantic-color-excludes: ("${color}")`);
        assert.doesNotMatch(css, new RegExp(`\\.is-${color}\\b`));
    });
}

test('colors can be written in any color space', () => {
    sound(`
        $light-bg: oklch(97% 0.01 250), $light-text: lab(20% 0 0), $dark-bg: oklch(18% 0.02 250),
        $light-surface-1: color(display-p3 0.9 0.92 0.95), $dark-border: hwb(220 20% 70%),
        $semantic-color-additions: ("brand": (light: oklch(60% 0.2 300), dark: oklch(70% 0.2 300), text-light: #fff, text-dark: #000))
    `);
});

test('a transparent color stays transparent', () => {
    const css = sound('$output-mode: "light", $light-border: rgb(0 0 0 / 12%), $light-surface-1: #ffffff80');
    declares(css, ':root { --nv-border: #0000001f }', ':root { --nv-surface-1: #ffffff80 }');
});

test('derived text colors are readable on their background', () => {
    const channel = byte => (byte / 255 <= 0.04045 ? byte / 255 / 12.92 : ((byte / 255 + 0.055) / 1.055) ** 2.4);
    const luminance = hex => {
        const digits = hex.length === 4 ? [...hex.slice(1)].map(digit => digit + digit) : hex.match(/\w\w/g);
        const [r, g, b] = digits.map(byte => channel(parseInt(byte, 16)));
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const contrast = (a, b) => {
        const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
        return (light + 0.05) / (dark + 0.05);
    };

    // The default palette plus two hues that HSL lightness misjudges the most
    const extra = ['"lemon": (light: hsl(60, 100%, 50%), dark: hsl(60, 100%, 50%), text-light: #000, text-dark: #000)',
        '"violet": (light: hsl(265, 100%, 50%), dark: hsl(265, 100%, 50%), text-light: #fff, text-dark: #fff)'];
    for (const mode of ['light', 'dark']) {
        const css = sound(`$output-mode: "${mode}", $semantic-color-additions: (${extra.join(', ')})`);
        const token = name => css.match(new RegExp(`--nv-${name}: (#\\w+);`))[1];
        const pairs = [...COLORS, 'lemon', 'violet'].flatMap(name => [
            [`fill-text-${name}`, `fill-${name}`],
            [`ink-${name}`, 'bg'],
            [`ink-${name}`, 'surface-1'],
            [`tint-text-${name}`, `tint-${name}`],
            [`tint-light-text-${name}`, `tint-light-${name}`],
            [`tint-dark-text-${name}`, `tint-dark-${name}`],
        ]);
        const poor = pairs
            .map(([text, background]) => ({ text, background, ratio: contrast(token(text), token(background)) }))
            .filter(({ ratio }) => ratio < 4.5)
            .map(({ text, background, ratio }) => `${mode}: ${text} on ${background} has ${ratio.toFixed(2)}`);
        assert.deepEqual(poor, []);
    }
});

// ── Themes ──────────────────────────────────────────────────────────────────
test('each theme mode compiles', () => {
    for (const mode of ['auto', 'prefer', 'light', 'dark']) sound(`$output-mode: "${mode}"`);
});

test('with both themes, every token is declared once and holds both colors', () => {
    // Colors only: components point some tokens at others, for the surface they paint.
    const tokens = css => [...css.matchAll(/^ +--nv-([\w-]+): ((?:#|light-dark).+);/gm)].map(([, name, value]) => [name, value]);
    const light = tokens(sound('$output-mode: "light"'));
    // What follows is the light palette, for print.
    const dark = new Map(tokens(sound('$output-mode: "dark"').split('@media print')[0]));
    const both = light.map(([name, value]) => [name, value === dark.get(name) ? value : `light-dark(${value}, ${dark.get(name)})`]);
    for (const mode of ['auto', 'prefer']) assert.deepEqual(tokens(sound(`$output-mode: "${mode}"`)), both, mode);
});

test('a theme is forced by color-scheme alone, and never in print', () => {
    const css = sound('$output-mode: "auto"');
    const force = theme => `@media screen | html.is-${theme},html:has(.theme-${theme}:checked),.theme-${theme}:not(input,option) { color-scheme: ${theme} }`;
    declares(css, force('light'), force('dark'), '@media screen | :root { color-scheme: light dark }');
    // Outside of @media screen there is only light.
    const unconditional = declarations(css).filter(declaration => /^[^@]*\{ color-scheme:/.test(declaration));
    assert.deepEqual(unconditional, [':root { color-scheme: light }']);
    // Once a bundler has replaced light-dark(), a section takes tokens of its own.
    declares(css, ':root,.theme-light,.theme-dark { --nv-bg: light-dark(#f0f2f4,#14161a) }');
});

// ── Lengths and Breakpoints ─────────────────────────────────────────────────
test('icon compensations take 0 and any unit', () => {
    const css = sound('$button-icon-x-compensation: 1px, $button-icon-y-compensation: 0, $text-icon-y-compensation: .02em');
    declares(css, '.button .icon { margin-inline-start: calc(-.3em + 1px) }', '.button .icon.yc-up1 { transform: translateY(-.5px) }');
});

test('label compensation takes 0 and any unit', () => {
    declares(sound('$control-label-y-compensation: 0'), '.tag { padding-block: .25em .25em }', '.button { padding-block: .375em .375em }');
    declares(sound('$control-label-y-compensation: 1px'), '.tag { padding-block: calc(.25em - 1px) calc(.25em + 1px) }');
});

test('breakpoints can have other names, units and numbers', () => {
    const css = sound('$breakpoints: ("tablet": (min: 48em, container: 46em), "desktop": (min: 75em, container: 70em))');
    declares(css, '@media screen and (width < 48em) | .has-direction-row-mobile { flex-direction: row !important }');
    assert.match(css, /\.is-hidden-tablet\b/);
    assert.doesNotMatch(css, /769px|-sm\b/);
});

test('columns can stay side by side on phones', () => {
    const css = sound('$column-count: 12');
    const phone = '@media screen and (width < 769px) | ';
    declares(css, `${phone}.row.is-mobile { display: flex }`, `${phone}.row.is-mobile>.col.is-6 { width: 50% }`, `${phone}.row.is-mobile>.col.has-offset-3 { margin-inline-start: 25% }`);
    // Only stacked columns lose the gap to the side.
    declares(css, `${phone}.row:not(.is-mobile) { margin-inline: 0 }`, `${phone}.row:not(.is-mobile)>.col { padding-inline: 0 }`);
});

// ── Everything Else ─────────────────────────────────────────────────────────
test('feature switches compile in their other position', () => {
    sound('$css-layers: true, $spacing-logical: false, $form-validation-styling: false, $column-count: 12, $text-min-contrast: 1');
});

test('the base preset can be adjusted', () => {
    const css = sound('$column-count: 16, $semantic-color-excludes: ("bright", "dim")', 'base');
    declares(css, '@media screen and (min-width: 769px) | .col.is-16 { width: 100% }');
    assert.match(css, /\.is-primary\b/);
});

test('the app preset has what an application needs, and can be adjusted', () => {
    const css = sound('', 'app');
    const colors = new Set([...css.matchAll(/\.button\.is-(\w+) \{\n +background-color: var\(--nv-fill-\1\)/g)].map(match => match[1]));
    assert.deepEqual([...colors], ['primary', 'link', 'success', 'warning', 'danger']);
    declares(css, '@media screen and (min-width: 769px) | .col.is-12 { width: 100% }', '@media screen and (min-width: 1152px) | .col.is-12-md { width: 100% }');
    assert.doesNotMatch(css, /-lg\b|-xl\b|\.is-13\b/);

    // The container widths depend on the gap, in the preset as in the config.
    const gap = sound('$viewport-gap: 48px', 'app');
    declares(gap, '@media screen and (width < 769px) | .container { padding-inline: 24px }', '@media screen and (min-width: 1152px) | .container { max-width: 1056px }');

    const adjusted = sound('$semantic-color-excludes: ("dim"), $breakpoints: ("wide": (min: 1000px, container: 960px))', 'app');
    assert.match(adjusted, /\.is-info\b/);
    assert.match(adjusted, /\.is-12-wide\b/);
    declares(adjusted, '@media screen and (min-width: 1000px) | .container { max-width: 960px }');
});

test('a setting that cannot work is named in the error', () => {
    const color = (entry, more = '') => `$semantic-color-additions: ("brand": (${entry}))${more}`;
    const complete = 'light: #00f, dark: #00f, text-light: #fff, text-dark: #fff';
    const errors = {
        [`$semantic-colors: ("brand": (${complete}))`]: /nuvio: \$semantic-colors has no "link" entry/,
        '$navbar-breakpoint: "tablet"': /nuvio: \$breakpoints has no "tablet"/,
        '$output-mode: "atuo"': /nuvio: \$output-mode is "atuo"/,
        '$semantic-color-excludes: ("primry")': /nuvio: \$semantic-color-excludes has "primry"/,
        [color('light: #00f, dark: #00f, text-light: #fff')]: /nuvio: the color "brand" has no "text-dark"/,
        [color(`${complete}, tint-drak: (light: #000, dark: #000)`)]: /nuvio: the color "brand" has "tint-drak"/,
        [color(`${complete}, hover: #00c`)]: /nuvio: "hover" of the color "brand" has "#00c"/,
        [color(`${complete}, hover: (ligth: #00c)`)]: /nuvio: "hover" of the color "brand" has "ligth"/,
    };
    for (const [settings, message] of Object.entries(errors)) assert.throws(() => build(settings), message, settings);
});

test('settings that merely look incomplete are no errors', () => {
    const link = '"link": (light: #00f, dark: #00f, text-light: #fff, text-dark: #fff)';
    // The presets exclude built-in colors, which a map of your own may lack.
    for (const set of Object.keys(SETS)) sound(`$semantic-colors: (${link}), $semantic-color-excludes: ("secondary", "bright", "dim")`, set);
    // A single-theme build has no use for the text color of the other theme.
    sound('$output-mode: "light", $semantic-color-additions: ("brand": (light: #00f, dark: #00f, text-light: #fff))');
    sound('$output-mode: "dark", $semantic-color-additions: ("brand": (light: #00f, dark: #00f, text-dark: #fff))');
    // Pinned in one theme, derived in the other.
    sound('$semantic-color-additions: ("brand": (light: #00f, dark: #00f, text-light: #fff, text-dark: #fff, hover: (light: #00c)))');
});

// ── Ideas ───────────────────────────────────────────────────────────────────
test('the ideas compile after Nuvio, with layers as well', () => {
    for (const layers of [false, true]) {
        const { css, warnings } = compile(`
            @use "nuvio/src/config" with ($css-layers: ${layers});
            @use "nuvio/src/includes-full";
            @use "nuvio/ideas/sidebar-nav/sidebar-nav";
            @use "nuvio/ideas/multi-toggle/multi-toggle";
        `);
        assert.deepEqual(warnings, []);
        assert.deepEqual(problems(css), []);
    }
});

test('ideas/sidebar-nav/sidebar-nav.css is what its Sass compiles to', () => {
    const committed = fs.readFileSync(path.join(ROOT, 'ideas/sidebar-nav/sidebar-nav.css'), 'utf8');
    const { css } = compile('@use "nuvio/ideas/sidebar-nav/sidebar-nav";');
    assert.ok(committed.trim() === css.trim(), 'it is stale – run ideas/sidebar-nav/build-css.sh');
});
