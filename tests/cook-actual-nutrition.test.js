const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const { test } = require('node:test');
const metrics = ['kcal', 'protein', 'fat', 'carbs', 'fiber'];
const copy = value => JSON.parse(JSON.stringify(value));
function near(a, b, label) {
  if (a === null || b === null) return assert.equal(a, b, label);
  assert.ok(Number.isFinite(a) && Number.isFinite(b) && Math.abs(a-b) <= 1e-8 * Math.max(1, Math.abs(b)), `${label}: ${a} != ${b}`);
}
function openBook(data = {}) {
  const storage = new Map(Object.entries(data).map(([k,v])=>[k,typeof v==='string'?v:JSON.stringify(v)]));
  const ctx = vm.createContext({console,structuredClone,localStorage:{getItem:key=>storage.get(key)??null,setItem:(key,value)=>storage.set(key,value),removeItem:key=>storage.delete(key)}});
  vm.runInContext(['products','recipes','store','nutrition','weeklyPlanner'].map(name=>fs.readFileSync(path.join(__dirname,'..','js',name+'.js'),'utf8')).join('\n') + `
    this.api={recipes:loadRecipes(),calcRecipe,scaleRecipe,calculateCookNutrition,cookActualSnapshot,
      validCookActual,publicCookActual,reportionCookActual,findProduct,weeklyPlanner,setCustomProducts: items => {customProducts=items;PRODUCTS=buildProducts();}};
  `,ctx);
  return ctx.api;
}
function session(api, recipe, factor = 1) {
  const planned=api.scaleRecipe(recipe,factor);
  return {id:'cook-test-'+recipe.id,scaleFactor:factor,base:copy(recipe.ingredients),planned:copy(planned.ingredients),
    ingredients:copy(planned.ingredients),baseServings:api.calcRecipe(recipe).total.servings,plannedServings:planned.servings,
    baseYield:recipe.yieldGrams??null,method:recipe.method??'raw',nutritionBasis:recipe.nutritionBasis??null,
    preparedComponent:recipe.preparedComponent??null,nutritionReview:recipe.nutritionReview??null,steps:copy(recipe.steps||[])};
}
function auditAll(api) {
  let adjusted=0;
  const partial=[];
  for(const recipe of api.recipes){
    const run=session(api,recipe,0.5);
    const before=JSON.stringify(recipe);
    const planned=api.calcRecipe(api.scaleRecipe(recipe,.5)).total;
    const actualUnchanged=api.calculateCookNutrition(recipe,run).total;
    for(const key of metrics)near(actualUnchanged[key],planned[key],recipe.id+' unchanged '+key);
    const index=run.ingredients.findIndex(i=>Number(i.amount)>0&&i.unit!=='по вкусу');
    if(index>=0){run.ingredients[index].amount*=1.3;adjusted++;}
    run.actualServings=2.75;
    run.actualYieldGrams=725;
    const calculated=api.calculateCookNutrition(recipe,run).total;
    const reference=api.calcRecipe({...recipe,ingredients:run.ingredients,servings:2.75,yieldGrams:725}).total;
    for(const key of metrics){near(calculated[key],reference[key],recipe.id+' total '+key);near(calculated.perServing[key],reference.perServing[key],recipe.id+' portion '+key);near(calculated.per100g[key],reference.per100g[key],recipe.id+' 100g '+key);}
    const snapshot=api.cookActualSnapshot(recipe,run);
    assert.ok(api.validCookActual(snapshot),recipe.id+' snapshot');
    assert.equal(snapshot.servings,2.75);
    assert.equal(snapshot.yieldGrams,725);
    assert.equal(snapshot.ingredients.length,run.ingredients.length);
    if(!snapshot.nutrition.complete||!snapshot.nutrition.fiberComplete)partial.push({title:recipe.title,kbju:snapshot.nutrition.complete,fiber:snapshot.nutrition.fiberComplete});
    for(const key of metrics)near(snapshot.nutrition[key],(key==='fiber'?reference.fiberComplete:reference.complete)?reference.perServing[key]:null,recipe.id+' menu '+key);
    assert.equal(JSON.stringify(recipe),before,recipe.id+' source unchanged');
  }
  return {recipes:api.recipes.length,adjusted,partial};
}

test('Фактический состав каждой стартовой карточки рассчитывается при готовке и сохраняет проверяемый снимок',()=>{
  const result=auditAll(openBook());assert.equal(result.recipes,202);
  assert.deepEqual(result.partial.map(item=>item.title),['Жареная курица с вафлями на пахте','Запечённая груша на овсяно-яблочной основе']);
  console.log('Фактический состав, встроенные:',result);
});
test('Оба измеряемых варианта сохраняют полный расчёт при независимой правке ингредиентов',()=>{
  const api=openBook();
  const changes=[['seed-32-measured-v1',{'Куриное бедро во фритюре в панировке (без кожи)':400,'Растительное масло':45}],
    ['child-baked-pear-apple-oats-maple-v1',{'Груша очищенная':180,'Кленовый сироп':20,'Овсяные хлопья':35}]];
  for(const [id,amounts] of changes){
    const recipe=api.recipes.find(item=>item.id===id);const run=session(api,recipe);
    for (const [product,amount] of Object.entries(amounts)) run.ingredients.find(item=>item.product===product).amount=amount;
    run.actualServings=2;run.actualYieldGrams=520;
    const snapshot=api.cookActualSnapshot(recipe,run);
    const reference=api.calcRecipe({...recipe,ingredients:run.ingredients,servings:2,yieldGrams:520}).total;
    assert.ok(api.validCookActual(snapshot),id);assert.equal(snapshot.nutrition.complete,true,id);assert.equal(snapshot.nutrition.fiberComplete,true,id);
    for (const key of metrics) {
      near(snapshot.total[key],reference[key],id+' total '+key);
      near(snapshot.nutrition[key],reference[key]/2,id+' portion '+key);
      near(snapshot.total.per100g[key],reference[key]/5.2,id+' 100g '+key);
    }
    const engine = api.weeklyPlanner;
    const input = {startDate:'2026-12-28',participants:[{id:'m',name:'Участник',portions:1,meals:['breakfast']}],
      meals:['breakfast'],preferences:{batchCooking:true,batchDays:1,batchMeals:['breakfast']},seed:42};
    let plan = engine.generate(input,[]);
    plan = engine.addEntry(plan,plan.slots[0].id,id,{m:1},input,[recipe]);
    plan = engine.addEntry(plan,plan.slots[1].id,id,{m:1},input,[recipe]);
    assert.equal(plan.batches.length,1,id+' shared batch');
    const actualPlan = engine.recordCookActual(plan,engine.cookTarget(plan,plan.batches[0]),snapshot,input,[recipe]).plan;
    const summary = engine.summarize(actualPlan);
    for (const key of metrics) {
      near(summary.days[0].peopleById.m.totals[key],reference[key]/2,id+' first day '+key);
      near(summary.days[1].peopleById.m.totals[key],reference[key]/2,id+' second day '+key);
      near(summary.participants.m.weekly[key],reference[key],id+' week '+key);
    }
  }
});
test('Треска, фактическое количество масла и добавление овощей меняют КБЖУ и клетчатку',()=>{
  const api=openBook();const recipe=api.recipes.find(r=>r.id==='child-cod-yogurt-meatballs-gastronom-v1');
  const run=session(api,recipe,.5);const planned=api.calculateCookNutrition(recipe,run).total;
  run.ingredients.find(i=>i.product==='Масло сливочное').amount=20;
  run.ingredients.push({product:'Морковь',amount:100,unit:'г'});
  run.actualServings=4;run.actualYieldGrams=620;
  const actual=api.cookActualSnapshot(recipe,run);
  assert.ok(api.validCookActual(actual));assert.equal(actual.servings,4);assert.equal(actual.total.yieldMeasured,true);
  assert.ok(actual.total.kcal<planned.kcal);assert.ok(actual.total.fiber>planned.fiber);
  for(const key of metrics)near(actual.nutrition[key],actual.total[key]/4,key);
  assert.equal(actual.ingredients.find(i=>i.product==='Треска').amount,400);
  assert.equal(recipe.ingredients.find(i=>i.product==='Масло сливочное').amount,80);
});
test('Уточнение выхода и порций сохраняет исторические КБЖУ после обновления справочника',()=>{
  const api=openBook();const recipe=api.recipes.find(r=>r.id==='child-cod-yogurt-meatballs-gastronom-v1');const run=session(api,recipe,.5);
  const original=api.cookActualSnapshot(recipe,run);assert.ok(api.validCookActual(original));
  const product=api.findProduct('Треска');api.setCustomProducts([{...product,kcal:product.kcal*2}]);
  const projection=api.reportionCookActual(original,2,500);
  assert.ok(api.validCookActual(projection));assert.equal(projection.yieldGrams,500);assert.equal(projection.total.yieldMeasured,true);
  for(const key of metrics){near(projection.total[key],original.total[key],key+' total');near(projection.nutrition[key],original.total[key]/2,key+' portion');near(projection.total.per100g[key],original.total[key]/5,key+' 100g');}
  assert.notEqual(api.cookActualSnapshot(recipe,run).total.kcal,original.total.kcal);
  assert.equal(api.reportionCookActual(projection,2,500).savedAt,projection.savedAt);
});
test('Неизвестный продукт даёт частичный расчёт, а личные поля в меню не попадают',()=>{
  const api=openBook();const recipe={id:'private-example',ingredients:[{product:'Яблоко',amount:100,unit:'г'}],servings:2,method:'raw',steps:[]};
  const run=session(api,recipe);run.ingredients.push({product:'Неизвестный продукт',amount:25,unit:'г',privateNote:'личная запись'});
  const snapshot=api.cookActualSnapshot(recipe,run);assert.ok(api.validCookActual(snapshot));
  assert.equal(snapshot.nutrition.complete,false);assert.equal(snapshot.nutrition.kcal,null);assert.ok(snapshot.nutrition.known.kcal>0);
  assert.equal(snapshot.nutrition.fiberComplete,false);assert.ok(snapshot.nutrition.known.fiber>0);
  const publicValue=api.publicCookActual({...snapshot,note:'личная запись',ingredients:snapshot.ingredients.map(i=>({...i,photo:'private'}))});
  assert.ok(api.validCookActual(publicValue));assert.equal(publicValue.note,undefined);assert.equal(publicValue.ingredients[0].photo,undefined);
  assert.equal(api.validCookActual({...snapshot,nutrition:{...snapshot.nutrition,kcal:123}}),false);
});

test('Исходный взвешенный выход используется лишь как оценка неизменной закладки',()=>{
  const api=openBook();const recipe={id:'weighted',servings:4,yieldGrams:300,method:'raw',ingredients:[{product:'Яблоко',amount:400,unit:'г'}],steps:[]};
  const run=session(api,recipe,.5);let result=api.cookActualSnapshot(recipe,run);
  assert.equal(result.yieldGrams,null);assert.equal(result.total.yieldGrams,150);assert.equal(result.total.yieldFromBase,true);assert.equal(result.total.yieldMeasured,false);
  run.ingredients[0].amount=180;result=api.cookActualSnapshot(recipe,run);
  assert.equal(result.total.yieldFromBase,false);assert.equal(result.total.yieldGrams,180);assert.equal(result.yieldGrams,null);
});

test('Явно неизвестное количество порций не подменяется плановым',()=>{
  const api=openBook();const recipe=api.recipes.find(r=>r.id==='child-cod-yogurt-meatballs-gastronom-v1');
  const run=session(api,recipe,.5);
  assert.equal(api.cookActualSnapshot(recipe,run).servings,3);
  run.actualServings=null;
  const actual=api.cookActualSnapshot(recipe,run);
  assert.ok(api.validCookActual(actual));assert.equal(actual.servings,null);assert.equal(actual.total.perServing,null);
  assert.ok(actual.total.kcal>0);assert.equal(actual.nutrition.kcal,null);assert.equal(actual.nutrition.fiber,null);
});

const backup=process.env.RECIPES_ACTUAL_BACKUP;
if(backup)test('Фактическая готовка проверена на текущей семейной книге',()=>{
  const data=JSON.parse(fs.readFileSync(backup,'utf8')).data;console.log('Фактический состав, семейная книга:',auditAll(openBook(data)));
});
