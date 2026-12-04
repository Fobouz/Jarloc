import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { createPatchouliExport } from '../src/core/exporters/patchouliExporter.js';
import {
    extractPatchouliStrings,
    applyPatchouliTranslations,
    protectPatchouliMacros,
    restorePatchouliMacros,
} from '../src/core/processors/patchouliProcessor.js';

const path = 'assets/example/patchouli_books/guide/en_us/entries/start.json';
const book = {name:'Guide',icon:'minecraft:book',category:'example:root',pages:[{type:'patchouli:text',text:'Open $(l:example:start)the guide$(/l).',title:'Introduction'},{type:'patchouli:crafting',recipe:'example:wand'}]};
const makeZip = () => new JSZip().file(path,JSON.stringify(book));

test('a localized JAR preserves original book and all non-text fields',async()=>{
 const zip=makeZip();const source=await zip.file(path).async('string');
 const exported=await createPatchouliExport(zip,path,{'pages[0].text':'Abre $(l:example:start)la guía$(/l).'},'es');
 zip.file(exported.path,exported.content);
 const reopened=await JSZip.loadAsync(await zip.generateAsync({type:'nodebuffer'}));
 assert.equal(await reopened.file(path).async('string'),source);
 assert.equal(exported.path,path.replace('/en_us/','/es_es/'));
 const translated=JSON.parse(await reopened.file(exported.path).async('string'));
 assert.deepEqual(translated,{...book,pages:[{...book.pages[0],text:'Abre $(l:example:start)la guía$(/l).'},book.pages[1]]});
});
test('a standalone resource pack receives the reconstructed book',async()=>{
 const output=new JSZip().file('pack.mcmeta',JSON.stringify({pack:{pack_format:15,description:'Test'}}));
 const exported=await createPatchouliExport(makeZip(),path,{name:'Guía'},'es_es');output.file(exported.path,exported.content);
 const read=await JSZip.loadAsync(await output.generateAsync({type:'nodebuffer'}));
 assert.ok(read.file('pack.mcmeta'));assert.equal(JSON.parse(await read.file(exported.path).async('string')).pages[0].type,'patchouli:text');
});
test('partial updates retain previously translated text but original technical fields',async()=>{
 const zip=makeZip();zip.file(path.replace('/en_us/','/es_es/'),JSON.stringify({...book,name:'Guía anterior',icon:'wrong:icon'}));
 const exported=await createPatchouliExport(zip,path,{'pages[0].title':'Introducción'},'es');
 const result=JSON.parse(exported.content);assert.equal(result.name,'Guía anterior');assert.equal(result.icon,'minecraft:book');assert.equal(result.pages[0].title,'Introducción');
});
test('unknown fields, invalid types and prototype paths are rejected',()=>{
 for(const value of [{icon:'otra:cosa'},{'pages[8].text':'texto'},{name:null},{name:{text:'texto'}},JSON.parse('{"__proto__.polluted":"yes"}')]){
   assert.throws(()=>applyPatchouliTranslations(book,value));
 }
 assert.equal({}.polluted,undefined);assert.equal(book.name,'Guide');
});
test('missing or changed macros are rejected before export',async()=>{
 await assert.rejects(createPatchouliExport(makeZip(),path,{'pages[0].text':'Abre la guía.'},'es'),/macros/);
 await assert.rejects(createPatchouliExport(makeZip(),path,{'pages[0].text':'Abre $(l:other)la guía$(/l).'},'es'),/macros/);
});
test('unsupported language and malformed source paths fail explicitly',async()=>{
 await assert.rejects(createPatchouliExport(makeZip(),path,{},'../bad'));
 await assert.rejects(createPatchouliExport(makeZip(),'assets/example/lang/en_us.json',{},'es'));
 await assert.rejects(createPatchouliExport(new JSZip(),path,{},'es'));
});
test('English and simplified Chinese use explicit locale codes',async()=>{
 assert.equal((await createPatchouliExport(makeZip(),path,{},'en')).path,path);
 assert.ok((await createPatchouliExport(makeZip(),path,{},'zh')).path.includes('/zh_cn/'));
});
test('shorthand string pages are extracted, translated, reconstructed and protected for macros/variables',async()=>{
 const shorthandBook={
  name:'Mining',
  pages:['Find the copper vein',{type:'patchouli:text',text:'Return home'}],
 };
 const extracted=extractPatchouliStrings(shorthandBook);
 assert.deepEqual(extracted,{
  name:'Mining',
  'pages[0]':'Find the copper vein',
  'pages[1].text':'Return home',
 });

 const translated=applyPatchouliTranslations(shorthandBook,{
  'pages[0]':'Encuentra la veta de cobre',
  'pages[1].text':'Vuelve a casa',
 });
 assert.equal(typeof translated.pages[0],'string');
 assert.deepEqual(translated.pages,[
  'Encuentra la veta de cobre',
  {type:'patchouli:text',text:'Vuelve a casa'},
 ]);

 const zip=new JSZip().file(path,JSON.stringify(shorthandBook));
 const exported=await createPatchouliExport(zip,path,{
  'pages[0]':'Encuentra la veta de cobre',
  'pages[1].text':'Vuelve a casa',
 },'es');
 const exportedJson=JSON.parse(exported.content);
 assert.equal(typeof exportedJson.pages[0],'string');
 assert.deepEqual(exportedJson,{
  name:'Mining',
  pages:['Encuentra la veta de cobre',{type:'patchouli:text',text:'Vuelve a casa'}],
 });

 const macroBook={pages:['Mine $(item)copper$() at %s']};
 const macroExtracted=extractPatchouliStrings(macroBook);
 const {protectedText,map}=protectPatchouliMacros(macroExtracted['pages[0]']);
 assert.equal(protectedText.includes('$('),false);
 assert.equal(protectedText.includes('%s'),false);
 const restored=restorePatchouliMacros(protectedText.replace('Mine','Mina').replace('at','en'),map);
 const appliedMacro=applyPatchouliTranslations(macroBook,{'pages[0]':restored});
 assert.equal(appliedMacro.pages[0],'Mina $(item)copper$() en %s');
 assert.throws(()=>applyPatchouliTranslations(macroBook,{'pages[0]':'Mina cobre en %s'}));
 assert.throws(()=>applyPatchouliTranslations(macroBook,{'pages[0]':'Mina $(item)copper$()'}));
});
