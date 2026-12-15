import { measureSearch } from './measure-search';
import { strict as assert } from 'node:assert';
const samples = [];
for(let trial=0;trial<5;trial++){
  for(const syncOnTyping of [true,false]){
    const {rows,...result}=await measureSearch(10000,syncOnTyping);
    assert.equal(result.queries,40);
    assert.equal(result.hits,101820);
    samples.push({trial,syncOnTyping,...result});
  }
}
console.log(JSON.stringify(samples,null,2));
