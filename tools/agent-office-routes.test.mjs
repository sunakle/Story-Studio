import assert from 'node:assert/strict';
import test from 'node:test';
import {officeLevels as levels} from '../src/js/agent-office-levels.js';
import {officeRoute,officeWalkable} from '../src/js/agent-office.js';

const place=(level,x,y)=>({level,x,y});
test('The five offices have distinct walkable interiors, each linked back to the district',()=>{
  assert.deepEqual(Object.keys(levels).sort(),['analysis','archive','browser','district','queue','review']);
  // Include the furniture footprint: two rooms can share an exterior shell.
  const footprints=Object.values(levels).map(l=>l.ground.map((row,y)=>
    [...row].map((_,x)=>officeWalkable(l,x,y)?'.':'#').join('')).join('\n'));
  assert.equal(new Set(footprints).size,6);
  for(const [id,l] of Object.entries(levels)){
    assert.ok(l.ground.length>=4);
    for(const row of l.ground)assert.equal(row.length,l.ground[0].length,id);
    assert.ok(l.doors.length);
    for(const door of l.doors){
      assert.ok(officeWalkable(l,door.x,door.y),id+' door');
      const other=levels[door.to];
      assert.ok(officeWalkable(other,...door.arrival),id+' arrival');
      assert.ok(other.doors.some(d=>d.to===id));
    }
  }
});
test('Every desk is accessible by real tiled paths and doors for the collection, handoff and return trips',()=>{
  for(const role of ['collector','reviewer','verifier']){
    const first=levels.district.doors.find(d=>d.to==='queue');
    let origin=place('district',first.x,first.y);
    for(const id of ['queue','browser','analysis','review','archive','review','queue']){
      const end=place(id,...levels[id].desks[role]);
      const path=officeRoute(levels,origin,end);
      assert.ok(path?.length,role+': '+origin.level+' to '+id);
      assert.deepEqual(path.at(-1),end);
      let p=origin;
      for(const n of path){
        assert.ok(officeWalkable(levels[n.level],n.x,n.y));
        if(n.level===p.level)assert.equal(Math.abs(n.x-p.x)+Math.abs(n.y-p.y),1);
        else assert.ok(levels[p.level].doors.some(d=>d.x===p.x && d.y===p.y && d.to===n.level &&
          d.arrival[0]===n.x && d.arrival[1]===n.y),'Unexpected teleport from '+p.level+' to '+n.level);
        p=n;
      }
      origin=end;
    }
  }
});
test('A wall and an isolated floor tile both prevent a route',()=>{
  const l={ground:['.#.'],tiles:{'.':0,'#':{tile:1,blocked:true}},doors:[]};
  const start=place('district',0,0);
  assert.equal(officeRoute({district:l},start,place('district',1,0)),null);
  assert.equal(officeRoute({district:l},start,place('district',2,0)),null);
});
