'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const root=fs.existsSync(path.join(__dirname,'../web/catalogue.js'))?path.join(__dirname,'../web'):path.join(__dirname,'..');
const {sources,refresh,validate}=require(path.join(root,'catalogue.js'));
const {createRules}=require(path.join(root,'deck-rules.js'));
const read=name=>JSON.parse(fs.readFileSync(path.join(root,name),'utf8'));
const previous=read('catalogue.json'), overrides=read('catalogue-overrides.json');
const fixture=()=>({schemaVersion:1,scrapedAt:'2026-12-10T06:29:52.649Z',cards:previous.cards.filter(c=>c.name!=='Barbarian King').map(c=>({
  id:c.id,name:c.name,type:c.type,rarity:c.rarity,elixir:c.cost,hasHero:c.hasHero,hasEvolution:['Giant','Archer Queen'].includes(c.name)||c.hasEvolution
})).concat({id:26000108,name:'Barbarian King',type:'troop',rarity:'champion',elixir:7,hasHero:false,hasEvolution:false})});
const oldHeroList="export const HERO_CARD_NAMES = new Set<string>(['Giant', 'Knight']); export const HERO_EVOLUTION_NAMES = new Set<string>([]);";
test('Les flags explicites évitent tout appel à la source supprimée',async()=>{
  const snapshot=fixture(), requests=[];
  const data=await refresh(async(url,json)=>{
    requests.push([url,json]);if(url!==sources.cards) throw Error('HTTP 404');
    return snapshot;
  },previous,async()=>overrides);
  assert.deepEqual(requests,[[sources.cards,undefined]]);
  assert.equal(data.cards.length,new Set([...previous.cards.map(c=>c.name),'Barbarian King']).size);
  assert.equal(data.cards.find(c=>c.name==='Barbarian King').fr,'Roi des barbares');
  assert.equal(data.cards.find(c=>c.name==='Archer Queen').hasEvolution,true);
  assert.equal(data.cards.find(c=>c.name==='Giant').hasEvolution,previous.cards.find(c=>c.name==='Giant').hasEvolution);
  const oldModel=previous.cards.filter(c=>c.name!=='Barbarian King').map(c=>c.name), rules=createRules(data,oldModel);
  assert.deepEqual(rules.coverage(rules.arrange(['Barbarian King'])).unknown,['Roi des barbares']);
  assert.ok(rules.entry('Archer Queen'));
  assert.equal(rules.entry('Archer Queen::evolution'),null,'La règle hybride de décembre reste désactivée');
});
test('Un instantané ancien demande encore la liste héritée et échoue sans elle',async()=>{
  const data=fixture();delete data.cards.find(c=>c.name==='Giant').hasHero;const requests=[];
  const next=await refresh(async(url,json)=>{requests.push([url,json]);return url===sources.cards?data:oldHeroList;},previous,()=>overrides);
  assert.equal(next.cards.find(c=>c.name==='Giant').hasHero,true);
  assert.deepEqual(requests,[[sources.cards,undefined],[sources.heroes,false]]);
  const copy=structuredClone(previous);
  await assert.rejects(refresh(async(url)=>{if(url===sources.cards)return data;throw Error('HTTP 404');},previous,()=>overrides),/404/);
  assert.deepEqual(previous,copy);
});
test('Une source tronquée, des flags mal typés et une date invalide ne remplacent rien',async()=>{
  const readOverride=()=>overrides;
  const truncated=fixture();truncated.cards=truncated.cards.filter(c=>c.name!=='Giant');
  await assert.rejects(refresh(async()=>truncated,previous,readOverride),/omet/);
  const invalid=fixture();invalid.cards[0].hasEvolution='true';
  await assert.rejects(refresh(async()=>invalid,previous,readOverride),/invalides/);
  await assert.rejects(refresh(async()=>({...fixture(),scrapedAt:null}),previous,readOverride),/incomplet/);
});
test('Le catalogue officiel aussi récent ou plus récent est conservé',async()=>{
  const snapshot=fixture();delete snapshot.cards[0].hasHero;
  const official={...previous,source:'https://api.clashroyale.com/v1/cards',sourceUpdatedAt:snapshot.scrapedAt};
  assert.strictEqual(await refresh(async url=>{assert.equal(url,sources.cards);return snapshot;},official,()=>assert.fail('Pas besoin des corrections')),validate(official));
});
