'use strict';
/**
 * Installs the files package.json publishes and imports them the documented ways.
 */

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { after, before, test } = require('node:test');
const sass = require('sass');
const { ROOT } = require('./helpers');
const pkg = require('../package.json');

let project;

before(() => {
    project = fs.mkdtempSync(path.join(os.tmpdir(), 'nuvio-'));
    for (const file of ['package.json', ...pkg.files]) {
        fs.cpSync(path.join(ROOT, file), path.join(project, 'node_modules', pkg.name, file), { recursive: true });
    }
});

after(() => fs.rmSync(project, { recursive: true, force: true }));

const WAYS = {
    'a load path': ['', () => ({ loadPaths: [path.join(project, 'node_modules')] })],
    'pkg: URLs': ['pkg:', () => ({ importers: [new sass.NodePackageImporter(project)] })],
};

for (const [way, [prefix, options]] of Object.entries(WAYS)) {
    const compile = source => sass.compileString(source.replaceAll('"nuvio', `"${prefix}nuvio`), options()).css;

    test(`one import brings all of Nuvio, by ${way}`, () => {
        assert.equal(compile('@use "nuvio";'), sass.compile(path.join(ROOT, 'src/main-full-auto.scss')).css);
        assert.equal(
            compile('@use "nuvio" with ($light-bg: #fedcba);'),
            compile('@use "nuvio/src/config" with ($light-bg: #fedcba); @use "nuvio/src/includes-full";'),
        );
        assert.equal(
            compile('@use "nuvio/app" with ($light-bg: #fedcba);'),
            compile('@use "nuvio/src/config-app" with ($light-bg: #fedcba); @use "nuvio/src/includes-full";'),
        );
    });

    // Reached under two names, a module would load twice – and bring its
    // defaults the second time.
    test(`the settings hold for modules loaded afterwards, by ${way}`, () => {
        const css = compile(`
            @use "nuvio" as nuvio with ($light-bg: #fedcba, $radius: 7px);
            @use "nuvio/src/config" as c;
            @use "nuvio/src/config/themes" as t;
            @use "nuvio/ideas/sidebar-nav/sidebar-nav";
            .mine { @include t.theme("color", "text"); border-radius: c.$radius; margin: nuvio.$radius; }
        `);
        assert.equal(css.match(/--nv-bg:/g).length, 1);
        assert.match(css, /--nv-bg: light-dark\(#fedcba,/);
        assert.match(css, /\.mine \{\n  color: var\(--nv-text\);\n  border-radius: 7px;\n  margin: 7px;/);
    });
}
