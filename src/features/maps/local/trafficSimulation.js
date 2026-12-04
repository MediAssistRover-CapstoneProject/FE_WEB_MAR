import { samplePlan } from './dispatchPlan.js';

// The canonical zone contract has no synthetic multi-robot/obstacle scenario
// types. Keep the dispatch API stable while returning the unmodified plan.
export function applyTrafficScenario(_map,plan){
  return {...plan,fixtures:[],notes:[],events:[],outcome:'complete',blocked:null};
}

export function trafficState(_map,plan,elapsed){
  samplePlan(plan,elapsed);
  return {actors:[],occupancy:[],events:[]};
}
