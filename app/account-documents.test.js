'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const renderer = fs.readFileSync(path.join(__dirname, 'renderer', 'account-documents.js'), 'utf8');
const window = { AccountKit: { esc: (x) => String(x ?? ''), ico: () => '' }, AccountChat: { bridge: { isProtected: () => false } } };
const document = { readyState: 'complete', createElement: () => ({}) };
const context = { window, document, console, showToast() {}, setTimeout, clearTimeout, URL };
vm.createContext(context);
vm.runInContext(renderer, context);
const D = window.AccountDocuments;

assert.strictEqual(D.kindOf({ media_kind: 'fayl', mime: 'application/pdf', file_name: 'a.pdf' }), 'pdf');
assert.strictEqual(D.kindOf({ media_kind: 'fayl', mime: 'text/markdown', file_name: 'a.md' }), 'markdown');
assert.strictEqual(D.kindOf({ media_kind: 'fayl', mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', file_name: 'a.docx' }), 'office');
assert.strictEqual(D.kindOf({ media_kind: 'fayl', mime: 'application/x-msdownload', file_name: 'a.exe' }), 'other');
assert.strictEqual(D.canPreview({ media_kind: 'fayl', mime: 'application/pdf' }), true);
assert.strictEqual(D.canPreview({ media_kind: 'fayl', mime: 'text/html', file_name: 'x.html' }), false);
const markdown = D.markdownHtml('# Sarlavha\n**qalin** [havola](https://example.com)\n<script>alert(1)</script>');
assert(markdown.includes('<h1>Sarlavha</h1>'));
assert(markdown.includes('<strong>qalin</strong>'));
assert(markdown.includes('href="https://example.com"'));
assert(!markdown.includes('<script>'), 'raw HTML must be escaped');
assert(markdown.includes('&lt;script&gt;'));
const unsafeLink = D.markdownHtml('[x](javascript:alert(1))');
assert(!unsafeLink.includes('href="javascript:'), 'unsafe link protocol must not become an href');
console.log('account-documents: OK');
