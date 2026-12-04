import test from 'node:test';
import assert from 'node:assert/strict';
import { processSNBT } from '../src/core/parsers/snbtUtils.js';
import { readSNBTStrings } from '../src/core/parsers/snbtStrings.js';

test('quest strings decode escaped quotes, slashes and controls without ending lists early', () => {
    const source = String.raw`{
        id: "ABCDEF0123456789"
        title : "Press \"Mount\" now"
        description: ["First ] line" "Use \\ for a slash\nNext\tstep\r\b\f" "" "!" "Last line"]
        quests: [{id:"1234567890ABCDEF", dependencies:["ABCDEF0123456789"], tasks:[{type:"item", item:"minecraft:iron_ingot", count:3L}], rewards:[{type:"xp", xp:100}]}]
    }`;
    const output = processSNBT(source, 'chapter');
    assert.deepEqual(Object.values(output.keys), ['Press "Mount" now', 'First ] line', 'Use \\ for a slash\nNext\tstep\r\b\f', '!', 'Last line']);
    // Undo ONLY replaced tokens: every other byte must remain identical.
    const original = readSNBTStrings(source);
    const changed = readSNBTStrings(output.snbt);
    let restored = output.snbt;
    for (let i = changed.length - 1; i >= 0; i--) {
        if (changed[i].text.startsWith('{quest.')) {
            restored = restored.slice(0, changed[i].start) + source.slice(original[i].start, original[i].end) + restored.slice(changed[i].end);
        }
    }
    assert.equal(restored, source);
    assert.deepEqual(processSNBT(output.snbt, 'chapter').keys, {});
});

test('quoted field names, single quotes and comments do not create fake quest text', () => {
    const source = `{
        # title: "Fake title"
        "title": 'Real "title" ]'
        description: ['A ] line', 'After it']
        command: 'title: "Not a field"'
        nested: {title: "Nested title"}
        data: [I; 1, 2, 3]
    }`;
    const result = processSNBT(source, 'chapter');
    assert.deepEqual(Object.values(result.keys), ['Real "title" ]', 'A ] line', 'After it', 'Nested title']);
    assert.ok(result.snbt.includes('# title: "Fake title"'));
    assert.ok(result.snbt.includes(`command: 'title: "Not a field"'`));
});

test('malformed or ambiguous SNBT fails before any document is exported', () => {
    for (const source of [
        '{title:"Unclosed}', '{description:["Line"}', '{title:"A" title:"B"}',
        '{title:"A"} garbage', String.raw`{description:["Bad \u1234 escape"]}`,
        '{title:"First\nSecond"}', '{description:["a""b"]}', '{/* unclosed',
        '{description:["A"', '{title:}',
    ]) assert.throws(() => processSNBT(source, 'chapter'), /SNBT:/);
});

test('existing key identities stay stable and hash collisions cannot overwrite text', () => {
    assert.deepEqual(Object.keys(processSNBT('{title:"Hello"}', 'chapter').keys), ['quest.chapter.title.42628b2']);
    assert.throws(() => processSNBT('{description:["Aa" "BB"]}', 'chapter'), /colisión/);
});

test('technical SNBT item, tag, components and icon subtrees stay byte-for-byte intact while task title extracts', () => {
    const itemBlock = `item: { id: "mod:probe", Count: 1b, tag: { text: "Calibration sample", title: "NBT Title", lore: ["Raw NBT"] }, components: { text: "Comp" } }`;
    const iconBlock = `icon: { id: "minecraft:book", tag: { title: "Icon Tag" } }`;
    const source = `{
        id: "ABCDEF0123456789"
        ${iconBlock}
        tasks: [{ type: "item", title: "Deliver probe", ${itemBlock} }]
    }`;
    const output = processSNBT(source, 'chapter');
    assert.deepEqual(Object.values(output.keys), ['Deliver probe']);
    assert.ok(output.snbt.includes(itemBlock));
    assert.ok(output.snbt.includes(iconBlock));
    const [langKey] = Object.keys(output.keys);
    assert.ok(output.snbt.includes(`title: "{${langKey}}"`));
    for (const technicalText of ['Calibration sample', 'NBT Title', 'Raw NBT', 'Comp', 'Icon Tag']) {
        assert.ok(!Object.values(output.keys).includes(technicalText));
    }
});
