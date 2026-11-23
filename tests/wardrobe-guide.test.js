const {test}=require('node:test'),assert=require('node:assert/strict'),guide=require('../miniprogram/packages/wardrobe-guide/wardrobe-guide');
test('wardrobe examples use explicit categories and keep gender filtering',()=>{
 const male=guide.view({profile:{gender:'男'}});assert.equal(male.groups.length,6);assert.ok(male.groups.every(g=>g.items.length===4));assert.equal(male.groups[1].category,'上装');
 const female=guide.view({profile:{gender:'女'}});
 assert.ok(female.groups.some(g=>g.category==='裙装'));
 assert.ok(female.groups.every(g=>g.items.length&&g.items.every(x=>x.gender==='女')));
 assert.match(female.cover,/women/);
});
