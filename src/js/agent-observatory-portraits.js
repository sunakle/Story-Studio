import {rpgTileStyle} from './rpg-assets.js';

const bundled = {collector:230, reviewer:216, verifier:218};
let portraits = {}, pending;
export function loadPortraits() {
  return pending ??= Promise.resolve(window.sf?.agentPortraits?.()).then(result => { portraits=result || {}; }).catch(()=>{});
}
export function portraitStyle(role) {
  const picture=portraits[role];
  if (!picture) return rpgTileStyle(bundled[role] ?? 230,28);
  return "display:inline-block;width:24px;height:48px;image-rendering:pixelated;background-image:url('"+picture+"');background-position:left top;background-size:96px 48px;background-repeat:no-repeat";
}
