'use strict';
/**
 * Shared by the tests: compiling Sass the way a consumer does, and reading the
 * resulting CSS with a parser instead of regular expressions.
 */

const path = require('path');
const { pathToFileURL } = require('url');
const postcss = require('postcss');
const sass = require('sass');

const ROOT = path.resolve(__dirname, '..');

// Resolves nuvio and nuvio/… to this checkout, as a bundler does with node_modules.
const importer = {
    findFileUrl: url => (/^nuvio(\/|$)/.test(url)
        ? new URL(url.slice('nuvio/'.length), pathToFileURL(ROOT + path.sep))
        : null),
};

function compile(source, style = 'expanded') {
    const warnings = [];
    const { css } = sass.compileString(source, {
        style,
        importers: [importer],
        logger: { warn: message => warnings.push(message), debug() {} },
    });
    return { css, warnings };
}

// ── CSS ─────────────────────────────────────────────────────────────────────
// Compressed output writes the same selector, media query or value in fewer
// characters.
const squeeze = text => text
    .replace(/\s+/g, ' ')
    .replace(/ ?([>~+,]) ?/g, '$1')
    .replace(/\) ?and \(/g, ') and (')
    .trim();

function normalizeValue(value) {
    return value
        .replace(/\b0\./g, '.')
        .replace(/\btransparent\b/g, 'rgba(0,0,0,0)')
        .replace(/\s+/g, ' ')
        .replace(/ ?([,*/]) ?/g, '$1')
        .replace(/\( | \)/g, match => match.trim())
        .trim();
}

// Every declaration in source order, as "at-rules | selector { property: value }".
function declarations(css) {
    const result = [];
    postcss.parse(css).walkDecls(({ prop, value, important, parent }) => {
        const context = [];
        for (let node = parent; node.type !== 'root'; node = node.parent) {
            context.unshift(squeeze(node.type === 'atrule' ? `@${node.name} ${node.params}` : node.selector));
        }
        result.push(`${context.join(' | ')} { ${prop}: ${normalizeValue(value)}${important ? ' !important' : ''} }`);
    });
    return result;
}

// Custom properties a stylesheet declares, and those it reads without a fallback.
function customProperties(css) {
    const declared = new Set();
    const read = new Set();
    postcss.parse(css).walkDecls(({ prop, value }) => {
        if (prop.startsWith('--')) declared.add(prop);
        for (const [, name] of value.matchAll(/var\((--[\w-]+)\)/g)) read.add(name);
    });
    return { declared, read };
}

// Things that compile without complaint and are wrong all the same. Returns one
// line per problem, so an assertion on an empty list names them.
function problems(css) {
    const { declared, read } = customProperties(css);
    const found = [...read].filter(name => !declared.has(name)).map(name => `${name} is read but never declared`);
    postcss.parse(css).walkDecls(({ prop, value }) => {
        // Browsers drop the whole declaration for a unitless 0 in a calc() sum.
        if (/calc\(\s*0\s*[-+]|[-+]\s+0\s*\)/.test(value)) found.push(`${prop}: ${value} adds a unitless 0`);
        if (/undefined|NaN|\bnull\b|#\{/.test(value)) found.push(`${prop}: ${value} is a leftover of the build`);
    });
    return found;
}

module.exports = { ROOT, compile, customProperties, declarations, normalizeValue, problems };
