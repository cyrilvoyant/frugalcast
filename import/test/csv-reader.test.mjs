import test from 'node:test';
import assert from 'node:assert/strict';
import {parseCSV} from '../csv-reader.mjs';
test('CSV preserves quoted separators, escaped quotes, CRLF and missing interior rows',()=>{
  const r=parseCSV('date,value,note\r\n2024-01-01,2,"a,b"\r\n\r\n2024-01-03,4,"say ""hi"""\r\n');
  assert.deepEqual(r.rows,[['2024-01-01','2','a,b'],['','',''],['2024-01-03','4','say "hi"']]);
});
test('semicolon headers and no-header numeric data are explicit',()=>{
  assert.equal(parseCSV('date;value\n2024-01-01;1,5\n2024-01-02;2,5').separator,';');
  const r=parseCSV('NaN\n2\n3',{header:false});assert.equal(r.rows[0][0],'NaN');
});
test('ambiguous column counts and unterminated quoted cells are not repaired as values',()=>{
  assert.throws(()=>parseCSV('a,b\n1,2,3\n4,5'),/expected/);
  assert.throws(()=>parseCSV('a,b\n1,"bad\n2,3'),/unclosed/);
});

test('separator detection ignores quoted punctuation in a header',()=>{
  const r=parseCSV('"name, with, commas";value\nA;2\nB;3');
  assert.equal(r.separator,';');assert.deepEqual(r.names,['name, with, commas','value']);
});

test('no-header dates with decimal comma prefer semicolons and allow explicit override',()=>{
  assert.equal(parseCSV('2024-01-01;1,5\n2024-01-02;2,5',{header:false}).separator,';');
  assert.deepEqual(parseCSV('a;b,c\n1;2,3\n4;5,6',{separator:','}).names,['a;b','c']);
});
